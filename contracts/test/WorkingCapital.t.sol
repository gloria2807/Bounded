// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BoundedBase} from "./BoundedBase.t.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AgentPolicyRegistry} from "../src/AgentPolicyRegistry.sol";
import {TreasuryVault} from "../src/TreasuryVault.sol";
import {ProtectedCreditVault} from "../src/ProtectedCreditVault.sol";
import {OperatingReserve} from "../src/OperatingReserve.sol";

/// @notice Brief 2.1 / 2.3: user-set share of revenue into stock, revenue-funded purchases,
///         repaying from revenue, and spending borrowed working capital on running costs.
contract WorkingCapitalTest is BoundedBase {
    bytes32 internal constant REF1 = keccak256("x402-1");
    bytes32 internal constant REF2 = keccak256("x402-2");

    function _payAndAllocate(uint256 amount, bytes32 ref) internal {
        vm.prank(customer);
        usd.transfer(address(splitter), amount);
        vm.prank(agent);
        splitter.allocate(ref);
    }

    // ------------------------------------------------- user-set share of revenue into stock
    function test_RevenueEarmarksUserSetShare() public {
        _payAndAllocate(50_000, REF1); // no debt: treasury gets $0.04
        assertEq(treasury.totalRevenueReceived(), 40_000);
        assertEq(treasury.revenueToInvest(), 20_000, "50% of the treasury share");
    }

    function test_NonRevenueInflowIsNotEarmarked() public {
        vm.startPrank(owner);
        usd.mint(owner, 100e6);
        usd.approve(address(treasury), 100e6);
        treasury.fund(100e6, "seed");
        vm.stopPrank();
        assertEq(treasury.revenueToInvest(), 0);
    }

    function test_ZeroShareInvestsNothing() public {
        vm.prank(owner);
        treasury.setInvestBps(0);
        _payAndAllocate(50_000, REF1);
        assertEq(treasury.revenueToInvest(), 0);
        vm.prank(agent);
        vm.expectRevert(TreasuryVault.NothingToInvest.selector);
        treasury.investRevenue();
    }

    function test_InvestShareIsGovernanceOnlyAndBounded() public {
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        treasury.setInvestBps(10_000);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(TreasuryVault.InvalidShare.selector, uint16(10_001)));
        treasury.setInvestBps(10_001);
        vm.prank(owner);
        treasury.setInvestBps(10_000);
        assertEq(treasury.investBps(), 10_000);
    }

    function test_RevenueSourceSetOnce() public {
        vm.prank(owner);
        vm.expectRevert(TreasuryVault.RevenueSourceAlreadySet.selector);
        treasury.setRevenueSource(attacker);
    }

    // ------------------------------------------------- revenue-funded stock purchase
    function test_InvestRevenueBuysStockWithinBudget() public {
        _payAndAllocate(50_000, REF1);
        uint256 budget = treasury.revenueToInvest(); // 20_000 = $0.02
        uint256 stockBefore = stock.balanceOf(address(treasury));
        vm.prank(agent);
        (uint256 id, uint256 qty, uint256 cost) = treasury.investRevenue();
        assertEq(qty, (budget * 1e18) / PRICE, "floor of budget / price");
        assertLe(cost, budget, "never spends more than customers paid in");
        assertEq(stock.balanceOf(address(treasury)) - stockBefore, qty);
        assertEq(treasury.revenueToInvest(), budget - cost);
        assertEq(treasury.totalRevenueInvested(), cost);
        TreasuryVault.Acquisition memory a = treasury.acquisition(id);
        assertTrue(a.fromRevenue);
        assertEq(a.cost, cost);
    }

    function test_InvestRevenueIsAgentOnlyAndNeedsBudget() public {
        vm.prank(agent);
        vm.expectRevert(TreasuryVault.NothingToInvest.selector);
        treasury.investRevenue();
        _payAndAllocate(50_000, REF1);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.NotAgent.selector, attacker));
        treasury.investRevenue();
    }

    function testFuzz_InvestNeverExceedsBudget(uint32 amount) public {
        vm.assume(amount > 10);
        vm.prank(owner);
        usd.mint(address(splitter), amount);
        vm.prank(agent);
        splitter.allocate(REF1);
        uint256 budget = treasury.revenueToInvest();
        if ((budget * 1e18) / PRICE == 0) return;
        vm.prank(agent);
        (,, uint256 cost) = treasury.investRevenue();
        assertLe(cost, budget);
    }

    // ------------------------------------------------- repay from revenue while in debt
    function test_RevenueRepaysDebtWhileBorrowed() public {
        _protectAndBorrow();
        uint256 debtBefore = pool.debtOf(address(vault));
        uint256 earmarkBefore = treasury.revenueToInvest();
        _payAndAllocate(50_000, REF2);
        assertEq(debtBefore - pool.debtOf(address(vault)), 25_000, "50% of revenue repaid the loan");
        assertEq(usd.balanceOf(address(reserve)), 10_000, "reserve still funded first");
        assertEq(treasury.revenueToInvest() - earmarkBefore, 7_500, "50% of the $0.015 treasury share");
    }

    // ------------------------------------------------- spend borrowed working capital
    function test_AgentSpendsBorrowedFundsOnCompute() public {
        _protectAndBorrow();
        uint256 debt = pool.debtOf(address(vault));
        vm.startPrank(agent);
        vault.fundOperatingReserve(25e6);
        reserve.payExpense(CAT_COMPUTE, computeVendor, 25e6, "GPU compute invoice");
        vm.stopPrank();
        assertEq(usd.balanceOf(computeVendor), 25e6);
        assertEq(usd.balanceOf(address(vault)), BORROW - 25e6);
        assertEq(pool.debtOf(address(vault)), debt, "spending does not change the debt");
        assertEq(vault.protectedValue(), PROTECTED_VALUE, "collateral untouched");
    }

    function test_WorkingCapitalCappedByAgentLimit() public {
        _protectAndBorrow();
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.LimitExceeded.selector, 201e6, 200e6));
        vault.fundOperatingReserve(201e6);
    }

    function test_WorkingCapitalCannotExceedVaultCash() public {
        _protect();
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(ProtectedCreditVault.InsufficientVaultCash.selector, 10e6, 0));
        vault.fundOperatingReserve(10e6);
    }

    function test_WorkingCapitalNeedsPermission() public {
        _protectAndBorrow();
        uint256 perm = registry.PERM_DRAW_WORKING_CAPITAL();
        vm.prank(owner);
        registry.setPermissions(((1 << 11) - 1) & ~perm);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.MissingPermission.selector, agent, perm));
        vault.fundOperatingReserve(1e6);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.NotAgent.selector, attacker));
        vault.fundOperatingReserve(1e6);
    }

    function test_BorrowedFundsInReserveStillCannotBeInvested() public {
        _protectAndBorrow();
        vm.startPrank(agent);
        vault.fundOperatingReserve(25e6);
        vm.expectRevert(abi.encodeWithSelector(OperatingReserve.InvestmentDestinationBlocked.selector, address(market)));
        reserve.payExpense(CAT_COMPUTE, address(market), 1e6, "buy stock");
        vm.stopPrank();
    }

    function test_OperatingReserveSetOnce() public {
        vm.prank(owner);
        vm.expectRevert(ProtectedCreditVault.OperatingReserveAlreadySet.selector);
        vault.setOperatingReserve(attacker);
    }

    function test_ExerciseStillRepaysAfterSpending() public {
        _protectAndBorrow();
        vm.startPrank(agent);
        vault.fundOperatingReserve(25e6);
        reserve.payExpense(CAT_COMPUTE, computeVendor, 25e6, "compute");
        vault.exercisePut();
        vm.stopPrank();
        assertEq(pool.debtOf(address(vault)), 0, "put proceeds cover the debt regardless");
    }
}
