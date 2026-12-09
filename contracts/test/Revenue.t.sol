// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BoundedBase} from "./BoundedBase.t.sol";
import {RevenueSplitter} from "../src/RevenueSplitter.sol";
import {OperatingReserve} from "../src/OperatingReserve.sol";
import {AgentPolicyRegistry} from "../src/AgentPolicyRegistry.sol";

contract RevenueTest is BoundedBase {
    bytes32 internal constant REF1 = keccak256("x402-settlement-1");
    bytes32 internal constant REF2 = keccak256("x402-settlement-2");

    function _pay(uint256 amount) internal {
        vm.prank(customer);
        usd.transfer(address(splitter), amount); // what an x402 settlement does
    }

    function test_NoDebtSplitIs20Reserve80Treasury() public {
        _pay(50_000); // $0.05
        uint256 tBefore = usd.balanceOf(address(treasury));
        vm.prank(agent);
        splitter.allocate(REF1);
        assertEq(usd.balanceOf(address(reserve)), 10_000);
        assertEq(usd.balanceOf(address(treasury)) - tBefore, 40_000);
        assertEq(usd.balanceOf(address(splitter)), 0);
    }

    function test_WithDebtSplitIs20Reserve50Repay30Treasury() public {
        _protectAndBorrow();
        _pay(50_000);
        uint256 tBefore = usd.balanceOf(address(treasury));
        uint256 debtBefore = pool.debtOf(address(vault));
        vm.prank(agent);
        splitter.allocate(REF1);
        assertEq(usd.balanceOf(address(reserve)), 10_000);
        assertEq(debtBefore - pool.debtOf(address(vault)), 25_000);
        assertEq(usd.balanceOf(address(treasury)) - tBefore, 15_000);
    }

    function test_RepaymentShareCappedAtDebtRemainderToTreasury() public {
        _protectAndBorrow();
        // Repay all but $0.01 of debt.
        uint256 debt = pool.debtOf(address(vault));
        vm.startPrank(owner);
        usd.mint(owner, debt);
        usd.approve(address(pool), debt);
        pool.repay(address(vault), debt - 10_000);
        vm.stopPrank();
        _pay(50_000);
        uint256 tBefore = usd.balanceOf(address(treasury));
        vm.prank(agent);
        splitter.allocate(REF1);
        assertEq(pool.debtOf(address(vault)), 0);
        assertEq(usd.balanceOf(address(treasury)) - tBefore, 50_000 - 10_000 - 10_000);
    }

    function test_RevenueCannotBeAllocatedTwice() public {
        _pay(50_000);
        vm.prank(agent);
        splitter.allocate(REF1);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(RevenueSplitter.AlreadyAllocated.selector, REF1));
        splitter.allocate(REF1);
        // Different ref but nothing left: also reverts, funds were moved out.
        vm.prank(agent);
        vm.expectRevert(RevenueSplitter.NothingToAllocate.selector);
        splitter.allocate(REF2);
    }

    function test_RoundingRemainderGoesToTreasury() public {
        _protectAndBorrow();
        _pay(7); // 7 base units: reserve floor(1.4)=1, repay floor(3.5)=3, treasury 3
        uint256 tBefore = usd.balanceOf(address(treasury));
        vm.prank(agent);
        splitter.allocate(REF1);
        RevenueSplitter.Allocation memory a = splitter.allocation(0);
        assertEq(a.toReserve, 1);
        assertEq(a.toRepayment, 3);
        assertEq(a.toTreasury, 3);
        assertEq(a.toReserve + a.toRepayment + a.toTreasury, 7);
        assertEq(usd.balanceOf(address(treasury)) - tBefore, 3);
    }

    function testFuzz_AllocationConservesValue(uint64 amount, bool withDebt) public {
        vm.assume(amount > 0);
        if (withDebt) _protectAndBorrow();
        vm.prank(owner);
        usd.mint(address(splitter), amount);
        vm.prank(agent);
        splitter.allocate(REF1);
        RevenueSplitter.Allocation memory a = splitter.allocation(0);
        assertEq(a.toReserve + a.toRepayment + a.toTreasury, amount);
        assertEq(a.toReserve, uint256(amount) * 2_000 / 10_000);
    }

    function test_OnlyAllocatorCanAllocate() public {
        _pay(50_000);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(RevenueSplitter.NotAllocator.selector, attacker));
        splitter.allocate(REF1);
    }

    function test_ZeroRefAndEmptyAllocationRevert() public {
        vm.prank(agent);
        vm.expectRevert(RevenueSplitter.NothingToAllocate.selector);
        splitter.allocate(REF1);
        _pay(1);
        vm.prank(agent);
        vm.expectRevert(RevenueSplitter.ZeroRef.selector);
        splitter.allocate(bytes32(0));
    }

    function test_PayAndAllocateDirect() public {
        vm.startPrank(customer);
        usd.approve(address(splitter), 50_000);
        splitter.payAndAllocate(50_000, REF1);
        vm.stopPrank();
        assertEq(splitter.totalAllocated(), 50_000);
    }

    function test_SplitBoundsEnforced() public {
        vm.startPrank(owner);
        vm.expectRevert(RevenueSplitter.InvalidSplit.selector);
        splitter.setSplit(500, 5_000); // reserve below 10%
        vm.expectRevert(RevenueSplitter.InvalidSplit.selector);
        splitter.setSplit(2_000, 8_000); // repayment above 70%
        vm.expectRevert(RevenueSplitter.InvalidSplit.selector);
        splitter.setSplit(5_000, 6_000); // sums above 100%
        splitter.setSplit(3_000, 4_000);
        vm.stopPrank();
        vm.prank(agent);
        vm.expectRevert();
        splitter.setSplit(1_000, 0);
    }

    // ------------------------------------------------------- operating reserve
    function _fundReserve() internal {
        _pay(10e6);
        vm.prank(agent);
        splitter.allocate(REF1); // reserve gets $2
    }

    function test_ReserveCannotBeInvested() public {
        _fundReserve();
        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.InvestmentDestinationBlocked.selector, address(market)));
        reserve.payExpense(CAT_DATA, address(market), 1e6, "buy NVDA-DEMO");
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.InvestmentDestinationBlocked.selector, address(treasury)));
        reserve.payExpense(CAT_DATA, address(treasury), 1e6, "move to treasury");
        vm.stopPrank();
    }

    function test_ReserveCannotBeOptionOrLoanCollateral() public {
        _fundReserve();
        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.InvestmentDestinationBlocked.selector, address(puts)));
        reserve.payExpense(CAT_DATA, address(puts), 1e6, "collateral");
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.InvestmentDestinationBlocked.selector, address(vault)));
        reserve.payExpense(CAT_DATA, address(vault), 1e6, "collateral");
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.InvestmentDestinationBlocked.selector, address(pool)));
        reserve.payExpense(CAT_DATA, address(pool), 1e6, "collateral");
        vm.stopPrank();
        // Governance cannot whitelist a blocked destination either.
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.InvestmentDestinationBlocked.selector, address(market)));
        reserve.setPayee(address(market), CAT_DATA);
        // The reserve balance is never part of protected value.
        _protect();
        assertEq(vault.protectedValue(), PROTECTED_VALUE);
    }

    function test_OnlyAuthorisedExpensesCanBePaid() public {
        _fundReserve();
        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.PayeeNotApproved.selector, attacker, CAT_DATA));
        reserve.payExpense(CAT_DATA, attacker, 1e6, "x");
        bytes32 bad = keccak256("MARKETING");
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.CategoryNotApproved.selector, bad));
        reserve.payExpense(bad, dataVendor, 1e6, "x");
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.ExpenseAboveCategoryLimit.selector, 2_000_001, 2e6));
        reserve.payExpense(CAT_DATA, dataVendor, 2_000_001, "x");
        reserve.payExpense(CAT_DATA, dataVendor, 1e6, "market data");
        vm.stopPrank();
        assertEq(usd.balanceOf(dataVendor), 1e6);
        assertEq(reserve.expenseCount(), 1);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.NotAgent.selector, attacker));
        reserve.payExpense(CAT_DATA, dataVendor, 1e6, "x");
    }

    function test_ReserveRejectsZeroAndInsufficientBalance() public {
        _fundReserve();
        vm.startPrank(agent);
        vm.expectRevert(OperatingReserve.ZeroAmount.selector);
        reserve.payExpense(CAT_DATA, dataVendor, 0, "x");
        vm.stopPrank();
        vm.prank(owner);
        reserve.setCategory(CAT_DATA, true, 100e6, "big");
        vm.prank(owner);
        registry.setLimits(AgentPolicyRegistry.Limits(2_000e6, 100e6, 1_500e6, 100e6, 200e6));
        vm.prank(agent);
        vm.expectRevert(); // reserve only holds $2
        reserve.payExpense(CAT_DATA, dataVendor, 50e6, "x");
    }
}
