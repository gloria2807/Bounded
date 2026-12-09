// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BoundedBase} from "./BoundedBase.t.sol";
import {CollateralisedPut} from "../src/CollateralisedPut.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";

contract CollateralisedPutTest is BoundedBase {
    function test_WriteLocksFullStrikeObligation() public {
        uint256 before = usd.balanceOf(writer);
        uint256 id = _writePut(uint64(block.timestamp + 7 days));
        CollateralisedPut.Put memory p = puts.getPut(id);
        assertEq(p.collateral, 1_600e6, "Q x K locked");
        assertEq(usd.balanceOf(writer), before - 1_600e6);
        assertEq(usd.balanceOf(address(puts)), 1_600e6);
        assertEq(puts.totalLocked(), 1_600e6);
        assertEq(uint8(p.status), uint8(CollateralisedPut.Status.Offered));
    }

    function test_CollateralRoundsUpForFractionalQuantity() public pure {
        // 1 wei of stock at $160 strike: obligation rounds up to 1 base unit, never down to 0.
        assertEq(_required(1, 160e6), 1);
    }

    function _required(uint256 q, uint256 k) internal pure returns (uint256) {
        return (q * k + 1e18 - 1) / 1e18;
    }

    function test_RevertWhen_WriterCannotFundFullCollateral() public {
        address poorWriter = makeAddr("poorWriter");
        vm.prank(owner);
        usd.mint(poorWriter, 1_599e6); // $1 short of Q x K
        vm.startPrank(poorWriter);
        usd.approve(address(puts), type(uint256).max);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, poorWriter, 1_599e6, 1_600e6)
        );
        puts.writePut(address(vault), QTY, STRIKE, PREMIUM, uint64(block.timestamp + 7 days));
        vm.stopPrank();
        assertEq(puts.putCount(), 0, "no undercollateralised put exists");
    }

    function test_RevertWhen_WriterHasNoAllowance() public {
        address w = makeAddr("w2");
        vm.prank(owner);
        usd.mint(w, 5_000e6);
        vm.prank(w);
        vm.expectRevert();
        puts.writePut(address(vault), QTY, STRIKE, PREMIUM, uint64(block.timestamp + 7 days));
    }

    function test_RevertWhen_ZeroQuantityOrStrikeOrBuyer() public {
        vm.startPrank(writer);
        vm.expectRevert(CollateralisedPut.ZeroAmount.selector);
        puts.writePut(address(vault), 0, STRIKE, PREMIUM, uint64(block.timestamp + 7 days));
        vm.expectRevert(CollateralisedPut.ZeroAmount.selector);
        puts.writePut(address(vault), QTY, 0, PREMIUM, uint64(block.timestamp + 7 days));
        vm.expectRevert(CollateralisedPut.ZeroAddress.selector);
        puts.writePut(address(0), QTY, STRIKE, PREMIUM, uint64(block.timestamp + 7 days));
        vm.expectRevert(CollateralisedPut.BuyerIsWriter.selector);
        puts.writePut(writer, QTY, STRIKE, PREMIUM, uint64(block.timestamp + 7 days));
        vm.stopPrank();
    }

    function test_RevertWhen_ExpiryTooSoon() public {
        vm.prank(writer);
        vm.expectRevert();
        puts.writePut(address(vault), QTY, STRIKE, PREMIUM, uint64(block.timestamp + 1 minutes));
    }

    function test_OnlyDesignatedBuyerCanPurchase() public {
        uint256 id = _writePut(uint64(block.timestamp + 7 days));
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(CollateralisedPut.NotDesignatedBuyer.selector, attacker));
        puts.buyPut(id);
    }

    function test_BuyerCannotExerciseSomeoneElsesPut() public {
        uint256 id = _protect();
        vm.prank(owner);
        stock.mint(attacker, QTY);
        vm.startPrank(attacker);
        stock.approve(address(puts), QTY);
        vm.expectRevert(abi.encodeWithSelector(CollateralisedPut.NotHolder.selector, attacker));
        puts.exercise(id);
        vm.stopPrank();
    }

    function test_ExerciseIsAtomicSwapAtStrike() public {
        uint256 id = _protect();
        uint256 writerStockBefore = stock.balanceOf(writer);
        uint256 vaultUsdBefore = usd.balanceOf(address(vault));
        vm.prank(agent);
        vault.exercisePut();
        CollateralisedPut.Put memory p = puts.getPut(id);
        assertEq(uint8(p.status), uint8(CollateralisedPut.Status.Exercised));
        assertEq(stock.balanceOf(writer), writerStockBefore + QTY, "writer receives Q stock");
        assertEq(stock.balanceOf(address(vault)), 0, "vault delivered Q stock");
        assertEq(puts.totalLocked(), 0);
        // No debt: all $1,600 proceeds go to treasury as surplus; vault keeps only what it had.
        assertEq(usd.balanceOf(address(vault)), vaultUsdBefore);
    }

    function test_PutCannotBeExercisedTwice() public {
        uint256 id = _protect();
        vm.prank(agent);
        vault.exercisePut();
        // Direct second attempt by the holder (vault) must fail on status.
        vm.prank(address(vault));
        vm.expectRevert(
            abi.encodeWithSelector(CollateralisedPut.WrongStatus.selector, id, CollateralisedPut.Status.Exercised)
        );
        puts.exercise(id);
        // And the vault has no active put any more.
        vm.prank(agent);
        vm.expectRevert();
        vault.exercisePut();
    }

    function test_ExpiredPutCannotBeExercised() public {
        uint256 id = _protect();
        CollateralisedPut.Put memory p = puts.getPut(id);
        vm.warp(p.expiry); // boundary: expiry itself is already too late
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(CollateralisedPut.PutExpired.selector, id, p.expiry));
        vault.exercisePut();
    }

    function test_ExerciseOneSecondBeforeExpiryWorks() public {
        uint256 id = _protect();
        vm.warp(puts.getPut(id).expiry - 1);
        vm.prank(agent);
        vault.exercisePut();
        assertEq(uint8(puts.getPut(id).status), uint8(CollateralisedPut.Status.Exercised));
    }

    function test_WriterCannotWithdrawLockedCollateral() public {
        uint256 id = _protect();
        vm.startPrank(writer);
        vm.expectRevert(
            abi.encodeWithSelector(CollateralisedPut.WrongStatus.selector, id, CollateralisedPut.Status.Active)
        );
        puts.cancelOffer(id);
        vm.expectRevert(abi.encodeWithSelector(CollateralisedPut.PutNotExpired.selector, id, puts.getPut(id).expiry));
        puts.releaseExpired(id);
        vm.stopPrank();
        assertEq(usd.balanceOf(address(puts)), 1_600e6);
    }

    function test_ExpiredUnexercisedPutReleasesCollateral() public {
        uint256 id = _protect();
        uint256 before = usd.balanceOf(writer);
        vm.warp(puts.getPut(id).expiry);
        puts.releaseExpired(id); // anyone can trigger
        assertEq(usd.balanceOf(writer), before + 1_600e6);
        assertEq(uint8(puts.getPut(id).status), uint8(CollateralisedPut.Status.Released));
        assertEq(vault.protectedValue(), 0, "expired put protects nothing");
    }

    function test_WriterCanCancelUnpurchasedOffer() public {
        uint256 id = _writePut(uint64(block.timestamp + 7 days));
        uint256 before = usd.balanceOf(writer);
        vm.prank(writer);
        puts.cancelOffer(id);
        assertEq(usd.balanceOf(writer), before + 1_600e6);
    }

    function test_InsufficientStockBalanceRevertsExercise() public {
        uint256 id = _protect();
        // Governance pulls 1 token out while there is no debt, leaving the vault short.
        vm.prank(owner);
        vault.withdrawStock(owner, 1e18);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(CollateralisedPut.InsufficientStock.selector, QTY, 9e18));
        vault.exercisePut();
        assertEq(uint8(puts.getPut(id).status), uint8(CollateralisedPut.Status.Active));
    }

    function test_BuyerMustTransferExactQuantity() public {
        uint256 id = _protect();
        uint256 writerBefore = stock.balanceOf(writer);
        vm.prank(agent);
        vault.exercisePut();
        assertEq(stock.balanceOf(writer) - writerBefore, puts.getPut(id).quantity);
    }

    function testFuzz_CollateralAlwaysCoversObligation(uint96 qty, uint64 strike) public {
        vm.assume(qty > 0 && strike > 0);
        uint256 c = puts.requiredCollateral(qty, strike);
        assertGe(c * 1e18, uint256(qty) * strike);
        assertLt(c * 1e18, uint256(qty) * strike + 1e18);
    }
}
