// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BoundedBase} from "./BoundedBase.t.sol";
import {CreditPool} from "../src/CreditPool.sol";

/// @notice The full demo journey: earn -> allocate -> buy -> protect -> borrow -> shock -> recover.
contract WeekendScenarioTest is BoundedBase {
    function test_FullJourney() public {
        // EARN + ALLOCATE ($0.05, no debt yet): 20% reserve, 80% treasury.
        vm.prank(customer);
        usd.transfer(address(splitter), 50_000);
        vm.prank(agent);
        splitter.allocate(keccak256("settlement-1"));
        assertEq(usd.balanceOf(address(reserve)), 10_000);

        // BUILD TREASURY + PROTECT (Friday, price $180, strike $160).
        _protect();
        assertEq(vault.protectedValue(), 1_600e6);
        assertEq(pool.creditLimit(address(vault)), 1_120e6);

        // Over-limit request is rejected onchain.
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(CreditPool.ExceedsCreditLimit.selector, 1_300e6, 1_120e6, 1_120e6));
        vault.borrow(1_300e6, uint64(block.timestamp + 3 days));

        // BORROW $800.
        vm.prank(agent);
        vault.borrow(800e6, uint64(block.timestamp + 3 days));
        assertEq(pool.debtOf(address(vault)), 800e6);

        // SATURDAY: simulated price falls to $145 (offchain). Protected value is unchanged
        // because it never depended on market price.
        vm.warp(block.timestamp + 1 days);
        assertEq(vault.protectedValue(), 1_600e6);

        // AGENT RESPONSE: pause new borrowing.
        vm.prank(agent);
        registry.pauseBorrowing("Simulated weekend decline 180 -> 145");
        assertEq(pool.availableCredit(address(vault)), 0);

        // RECOVER: exercise. 10 tokens to writer, $1,600 to vault, debt repaid, surplus to treasury.
        uint256 debt = pool.debtOf(address(vault));
        uint256 writerStockBefore = stock.balanceOf(writer);
        uint256 treasuryBefore = usd.balanceOf(address(treasury));
        vm.prank(agent);
        vault.exercisePut();
        assertEq(stock.balanceOf(writer) - writerStockBefore, 10e18);
        assertEq(pool.debtOf(address(vault)), 0);
        assertEq(usd.balanceOf(address(treasury)) - treasuryBefore, 1_600e6 - debt);
        assertGt(debt, 800e6, "interest accrued and was paid first");
        assertLt(debt, 801e6);
    }
}
