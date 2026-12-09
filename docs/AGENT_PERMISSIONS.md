# Agent permissions

One agent, one restricted signer (`AGENT_PRIVATE_KEY`). Its authority lives in
`AgentPolicyRegistry` onchain. Prompts and AI output never grant anything.

## Permission bits

| Bit | Permission | Used by |
|---|---|---|
| 0 | `PERM_REQUEST_RESEARCH` | reserved (research is offchain) |
| 1 | `PERM_BUY_STOCK` | `TreasuryVault.buyStock` |
| 2 | `PERM_BUY_PUT` | `ProtectedCreditVault.buyProtection` |
| 3 | `PERM_BORROW` | `ProtectedCreditVault.borrow` |
| 4 | `PERM_REPAY` | `ProtectedCreditVault.repay` |
| 5 | `PERM_PAY_EXPENSE` | `OperatingReserve.payExpense` |
| 6 | `PERM_PAUSE_BORROWING` | `AgentPolicyRegistry.pauseBorrowing` |
| 7 | `PERM_EXERCISE_PUT` | `ProtectedCreditVault.exercisePut` |
| 8 | `PERM_MOVE_TREASURY` | `TreasuryVault.moveStockToCreditVault / moveUsdToCreditVault` |
| 9 | `PERM_ALLOCATE_REVENUE` | `RevenueSplitter.allocate` |
| 10 | `PERM_DRAW_WORKING_CAPITAL` | `ProtectedCreditVault.fundOperatingReserve` |

## Per-transaction limits (testnet deployment)

| Limit | Value |
|---|---|
| Max stock purchase | $2,000 |
| Max put premium | $50 |
| Max borrow per draw | $1,500 (the protected credit limit binds first) |
| Max operating expense | $50 (and each category has its own cap: $1 data, $50 compute) |
| Max treasury → vault dollar transfer | $100 |

## The agent may

Request research · buy approved mock stock · buy approved fully collateralised puts · borrow within
the protected limit · repay · pay approved expenses · pause new borrowing · exercise valid puts ·
trigger revenue allocation (the contract computes the split) · invest the revenue earmarked by the
user-set share · move borrowed dollars (never stock) into the operating reserve to pay approved expenses.

## The agent may not (and how it is enforced)

| Forbidden | Enforcement | Test |
|---|---|---|
| Change its permissions, limits, agent address or ownership | `onlyOwner` on every setter | `test_AgentCannotChangeItsOwnPermissionsOrLimits` |
| Unpause borrowing | `unpauseBorrowing` is `onlyOwner` | `test_AgentCanPauseButNotUnpause` |
| Spend the operating reserve on investments | Blocked destinations + payee/category allowlist | `test_ReserveCannotBeInvested` |
| Use the reserve as collateral | Reserve has no approve/transfer; not read by credit | `test_ReserveCannotBeOptionOrLoanCollateral` |
| Borrow beyond the protected limit | `CreditPool.borrow` reads the vault itself | `test_AgentCannotBorrowBeyondCreditLimit` |
| Supply its own protected value | Pool calls `vault.protectedValue()`, derived from the put contract | design |
| Remove protected collateral | `withdrawStock` is `onlyOwner` and blocked while debt > 0 | `test_AgentCannotWithdrawProtectedCollateral` |
| Remove the put while in debt | `releaseProtection` onlyOwner and blocked while debt > 0 | `test_ProtectionCannotBeReleasedWhileDebtRemains` |
| Buy undercollateralised or uncovered puts | Vault re-checks collateral and holdings | `test_AgentCannotProtectStockItDoesNotHold` |
| Exercise expired options | `exercise` requires `now < expiry` | `test_AgentCannotExerciseExpiredOption` |
| Override loan maturity rules | `LoanOutlivesProtection` | `test_RevertWhen_LoanMaturityTooCloseToPutExpiry` |
| Send lender funds elsewhere | Pool only transfers to the approved vault | `test_UnapprovedVaultCannotBorrow` |
| Change risk parameters | `onlyOwner`, bounded (LTV ≤ 80%) | `test_AgentCannotChangeRiskParameters` |
| Change the revenue split or invest share | `onlyOwner` on `setSplit` / `setInvestBps` | `test_InvestShareIsGovernanceOnlyAndBounded` |
| Invest more than customers paid in | `investRevenue` spends only `revenueToInvest` | `testFuzz_InvestNeverExceedsBudget` |
| Move borrowed funds anywhere but the reserve | `fundOperatingReserve` has one fixed destination, capped | `test_WorkingCapitalCappedByAgentLimit` |

## Governance

The owner (deployer on testnet) is the only role that can change policy. All policy contracts use
OpenZeppelin `Ownable` / `Ownable2Step`, so ownership can be transferred to a Safe multisig or a
`TimelockController` without code changes. The demo reset uses the owner key and is disabled with
`ENABLE_DEMO_ADMIN=false`.

Session keys / CDP wallet permissions: not used. The restriction lives in the contracts, which makes
it wallet-independent and verifiable; documenting it as such is more honest than relying on a
wallet-side policy.
