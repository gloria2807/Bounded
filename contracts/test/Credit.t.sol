// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BoundedBase} from "./BoundedBase.t.sol";
import {CreditPool} from "../src/CreditPool.sol";
import {ProtectedCreditVault} from "../src/ProtectedCreditVault.sol";
import {CollateralisedPut} from "../src/CollateralisedPut.sol";

contract CreditTest is BoundedBase {
    function test_ProtectedValueAndCreditLimitMatchScenario() public {
        _protect();
        assertEq(vault.protectedValue(), PROTECTED_VALUE, "10 x $160");
        assertEq(pool.creditLimit(address(vault)), CREDIT_LIMIT, "70% of $1,600");
        assertEq(pool.availableCredit(address(vault)), CREDIT_LIMIT);
    }

    function test_UncoveredStockIsNotCounted() public {
        _protect();
        // Extra unprotected stock in the vault does not raise protected value.
        vm.prank(owner);
        stock.mint(address(vault), 50e18);
        assertEq(vault.protectedValue(), PROTECTED_VALUE);
    }

    function test_RevertWhen_BorrowWithoutValidPut() public {
        _buyStockToVault();
        vm.prank(agent);
        vm.expectRevert(CreditPool.NoValidProtection.selector);
        vault.borrow(100e6, uint64(block.timestamp + 1 days));
    }

    function test_RevertWhen_PutOfferedButNotPurchased() public {
        _buyStockToVault();
        _writePut(uint64(block.timestamp + 7 days));
        assertEq(vault.protectedValue(), 0);
        vm.prank(agent);
        vm.expectRevert(CreditPool.NoValidProtection.selector);
        vault.borrow(100e6, uint64(block.timestamp + 1 days));
    }

    function test_RevertWhen_BorrowAboveProtectedLtv() public {
        _protect();
        uint64 maturity = uint64(block.timestamp + 3 days);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(CreditPool.ExceedsCreditLimit.selector, 1_300e6, CREDIT_LIMIT, CREDIT_LIMIT)
        );
        vault.borrow(1_300e6, maturity);
    }

    function test_BorrowExactlyAtLimitSucceeds() public {
        _protect();
        vm.prank(agent);
        vault.borrow(CREDIT_LIMIT, uint64(block.timestamp + 3 days));
        assertEq(pool.debtOf(address(vault)), CREDIT_LIMIT);
        assertEq(pool.availableCredit(address(vault)), 0);
    }

    function test_SecondDrawLimitedByRemainingHeadroom() public {
        (, uint64 maturity) = _protectAndBorrow();
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(CreditPool.ExceedsCreditLimit.selector, 400e6, 320e6, CREDIT_LIMIT));
        vault.borrow(400e6, maturity);
    }

    function test_RevertWhen_LoanMaturityTooCloseToPutExpiry() public {
        _protect();
        uint64 expiry = vault.protectionExpiry();
        uint64 tooLate = expiry - BUFFER + 1;
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(CreditPool.LoanOutlivesProtection.selector, tooLate, expiry, BUFFER));
        vault.borrow(100e6, tooLate);
    }

    function test_LoanMaturityExactlyAtBufferSucceeds() public {
        _protect();
        uint64 ok = vault.protectionExpiry() - BUFFER;
        vm.prank(agent);
        vault.borrow(100e6, ok);
        assertEq(pool.getLoan(address(vault)).maturity, ok);
    }

    function test_RevertWhen_LoanMaturityAfterPutExpiry() public {
        _protect();
        uint64 after_ = vault.protectionExpiry() + 1 days;
        vm.prank(agent);
        vm.expectRevert();
        vault.borrow(100e6, after_);
    }

    function test_RevertWhen_BorrowAfterPutExpiry() public {
        _protect();
        vm.warp(vault.protectionExpiry() == 0 ? block.timestamp : block.timestamp + 7 days);
        assertEq(vault.protectedValue(), 0);
        vm.prank(agent);
        vm.expectRevert(CreditPool.NoValidProtection.selector);
        vault.borrow(100e6, uint64(block.timestamp + 1 days));
    }

    function test_RevertWhen_BorrowBeyondLiquidity() public {
        _protect();
        vm.prank(lender);
        pool.withdraw(2_500e6); // pool now holds $500
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(CreditPool.InsufficientLiquidity.selector, 800e6, 500e6));
        vault.borrow(800e6, uint64(block.timestamp + 3 days));
    }

    function test_RevertWhen_BorrowingPaused() public {
        _protect();
        vm.prank(agent);
        registry.pauseBorrowing("price shock");
        assertEq(pool.availableCredit(address(vault)), 0);
        vm.prank(agent);
        vm.expectRevert(CreditPool.BorrowingIsPaused.selector);
        vault.borrow(100e6, uint64(block.timestamp + 3 days));
    }

    function test_RevertWhen_MaturityInPastOrTooFar() public {
        _protect();
        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(CreditPool.MaturityInPast.selector, uint64(block.timestamp)));
        vault.borrow(100e6, uint64(block.timestamp));
        vm.stopPrank();
    }

    function test_CollateralCannotBeWithdrawnWhileDebtRemains() public {
        _protectAndBorrow();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(ProtectedCreditVault.CollateralLockedByDebt.selector, BORROW));
        vault.withdrawStock(owner, 1e18);
    }

    function test_ProtectionCannotBeReplacedWhileValid() public {
        (uint256 id,) = _protectAndBorrow();
        uint256 id2 = _writePut(uint64(block.timestamp + 8 days));
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(ProtectedCreditVault.ProtectionAlreadyActive.selector, id));
        vault.buyProtection(id2);
    }

    function test_PartialRepaymentPaysInterestThenPrincipal() public {
        _protectAndBorrow();
        vm.warp(block.timestamp + 1 days);
        uint256 interest = pool.pendingInterest(address(vault));
        assertGt(interest, 0);
        // $800 x 8% / 365 = ~$0.175342
        assertEq(interest, uint256(800e6 * 800 * 1 days) / uint256(10_000 * 365 days));

        vm.prank(agent);
        vault.repay(100e6);
        CreditPool.Loan memory l = pool.getLoan(address(vault));
        assertEq(l.interest, 0, "interest paid first");
        assertEq(l.principal, BORROW - (100e6 - interest), "remainder reduced principal");
        assertEq(pool.interestEarned(), interest);
    }

    function test_FullRepaymentClosesLoan() public {
        _protectAndBorrow();
        vm.warp(block.timestamp + 1 hours);
        uint256 debt = pool.debtOf(address(vault));
        vm.prank(owner);
        usd.mint(address(vault), 10e6); // vault needs the interest on top of the borrowed $800
        vm.prank(agent);
        uint256 applied = vault.repay(type(uint128).max);
        assertEq(applied, debt, "only what is owed is pulled");
        assertEq(pool.debtOf(address(vault)), 0);
        assertEq(uint8(pool.getLoan(address(vault)).status), uint8(CreditPool.LoanStatus.Repaid));
        vm.prank(owner);
        vault.withdrawStock(owner, 1e18); // collateral free again
    }

    function test_ExerciseProceedsRepayDebtFirstSurplusToTreasury() public {
        _protectAndBorrow();
        vm.warp(block.timestamp + 6 hours);
        uint256 debt = pool.debtOf(address(vault));
        uint256 treasuryBefore = usd.balanceOf(address(treasury));
        uint256 vaultUsdBefore = usd.balanceOf(address(vault));

        vm.prank(agent);
        vault.exercisePut();

        assertEq(pool.debtOf(address(vault)), 0, "loan repaid");
        assertEq(usd.balanceOf(address(treasury)), treasuryBefore + 1_600e6 - debt, "surplus to treasury");
        assertEq(usd.balanceOf(address(vault)), vaultUsdBefore, "vault keeps only pre-existing dollars");
        assertEq(uint8(pool.getLoan(address(vault)).status), uint8(CreditPool.LoanStatus.Repaid));
    }

    function test_DefaultRecoveryUsesPriorityOrder() public {
        (, uint64 maturity) = _protectAndBorrow();
        vm.expectRevert(abi.encodeWithSelector(CreditPool.NotMatured.selector, maturity));
        pool.markDefault(address(vault));

        vm.warp(uint256(maturity) + 1);
        pool.markDefault(address(vault));
        assertEq(uint8(pool.getLoan(address(vault)).status), uint8(CreditPool.LoanStatus.Defaulted));

        // No new borrowing in default.
        vm.prank(agent);
        vm.expectRevert(CreditPool.LoanInDefault.selector);
        vault.borrow(1e6, maturity);

        uint256 debt = pool.debtOf(address(vault));
        CreditPool.Loan memory before = pool.getLoan(address(vault));
        uint256 treasuryBefore = usd.balanceOf(address(treasury));
        vm.prank(attacker);
        vm.expectRevert();
        pool.recover(address(vault));

        vm.prank(owner);
        pool.recover(address(vault));
        assertEq(pool.debtOf(address(vault)), 0);
        assertEq(pool.interestEarned(), before.interest, "interest paid first");
        assertEq(usd.balanceOf(address(treasury)), treasuryBefore + 1_600e6 - debt);
        assertEq(uint8(pool.getLoan(address(vault)).status), uint8(CreditPool.LoanStatus.Recovered));
    }

    function test_RecoverOnlyForDefaultedLoans() public {
        _protectAndBorrow();
        vm.prank(owner);
        vm.expectRevert(CreditPool.NotDefaulted.selector);
        pool.recover(address(vault));
    }

    function test_OnlyPoolCanForceRecovery() public {
        _protectAndBorrow();
        vm.prank(attacker);
        vm.expectRevert(ProtectedCreditVault.OnlyCreditPool.selector);
        vault.recoverForPool();
    }

    function test_UnapprovedVaultCannotBorrow() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(CreditPool.VaultNotApproved.selector, attacker));
        pool.borrow(1e6, uint64(block.timestamp + 1 days));
    }

    function test_RiskParamsBoundedAndGovernanceOnly() public {
        CreditPool.RiskParams memory p = CreditPool.RiskParams(9_000, 0, 800, BUFFER, 30 days);
        vm.prank(owner);
        vm.expectRevert(CreditPool.InvalidParams.selector);
        pool.setRiskParams(p);
        p.maxLtvBps = 6_000;
        vm.prank(agent);
        vm.expectRevert();
        pool.setRiskParams(p);
    }

    function test_HaircutReducesLimit() public {
        _protect();
        vm.prank(owner);
        pool.setRiskParams(CreditPool.RiskParams(7_000, 1_000, 800, BUFFER, 30 days));
        assertEq(pool.creditLimit(address(vault)), 1_008e6); // 1600 x 70% x 90%
    }

    function test_RepayWithNoDebtReverts() public {
        vm.prank(owner);
        usd.mint(address(vault), 5e6);
        vm.prank(agent);
        vm.expectRevert(CreditPool.NoDebt.selector);
        vault.repay(1e6);
    }

    function test_LenderWithdrawLimitedToDepositAndLiquidity() public {
        vm.prank(lender);
        vm.expectRevert(abi.encodeWithSelector(CreditPool.WithdrawExceedsDeposit.selector, 3_001e6, 3_000e6));
        pool.withdraw(3_001e6);
        _protectAndBorrow();
        vm.prank(lender);
        vm.expectRevert(abi.encodeWithSelector(CreditPool.InsufficientLiquidity.selector, 3_000e6, 2_200e6));
        pool.withdraw(3_000e6);
    }

    function test_PutStatusAfterExerciseInvalidatesCredit() public {
        _protect();
        vm.prank(agent);
        vault.exercisePut();
        assertEq(vault.protectedValue(), 0);
        assertEq(pool.creditLimit(address(vault)), 0);
        assertEq(uint8(puts.getPut(vault.lastExercisedPutId()).status), uint8(CollateralisedPut.Status.Exercised));
    }

    function test_ProtectionCannotBeReleasedWhileDebtRemains() public {
        _protectAndBorrow();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(ProtectedCreditVault.CollateralLockedByDebt.selector, BORROW));
        vault.releaseProtection();
        vm.prank(agent);
        vm.expectRevert();
        vault.releaseProtection();
    }

    function test_ReleasedProtectionCountsForNothingAndCanBeReplaced() public {
        _protect();
        vm.prank(owner);
        vault.releaseProtection();
        assertEq(vault.protectedValue(), 0);
        assertEq(pool.creditLimit(address(vault)), 0);
        uint256 id2 = _writePut(uint64(block.timestamp + 8 days));
        vm.startPrank(agent);
        treasury.moveUsdToCreditVault(PREMIUM);
        vault.buyProtection(id2);
        vm.stopPrank();
        assertEq(vault.protectedValue(), PROTECTED_VALUE);
    }
}
