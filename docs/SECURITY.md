# Security

**These contracts have not been audited.** They are testnet prototypes for a hackathon. Do not use
them with real funds.

## Test coverage

`pnpm contracts:test` runs 103 Foundry tests (including fuzz tests) across seven suites:

- **Put**: full Q×K collateral on write; short or unapproved writers revert; collateral rounds up;
  only the named buyer can purchase; only the holder can exercise; no double exercise; exercise at
  `expiry` reverts and at `expiry − 1` succeeds; writer cannot cancel or release an active put;
  expired puts release collateral; insufficient stock reverts exercise; exact quantity delivered;
  reentrant token blocked; failing token reverts with no partial settlement.
- **Credit**: no borrowing without a valid purchased put; LTV limit exact and +1 unit; second draws
  limited by headroom; maturity buffer boundary (exact and +1 second); maturity after expiry; borrow
  after expiry; liquidity cap; pause; collateral and protection locked while in debt; partial
  repayment pays interest first; full repayment; exercise routing; default + recovery priority;
  unapproved vaults; bounded risk parameters; haircut.
- **Revenue**: 20/80 and 20/50/30 splits; repayment capped at debt; no double allocation; rounding
  conserves every unit (fuzzed); allocator-only; split bounds; reserve cannot invest or fund
  collateral contracts; only approved category/payee/cap; zero and insufficient amounts.
- **Agent**: cannot change permissions, limits, agent, ownership, risk parameters or splits; cannot
  exceed spending limits or premium limit; cannot borrow above limit; cannot exercise expired options;
  cannot withdraw collateral; revoked permissions apply immediately; can pause but not unpause.
- **General**: zero amounts, insufficient balances, inventory/slippage, invalid addresses, one-time
  wiring, multiplier changes, EIP-3009 signatures and replay, faucet cooldown.
- **Working capital**: user-set invest share (governance-only, bounded, only RevenueSplitter inflows
  count), revenue-funded purchase never exceeds the earmark (fuzzed), repayment from revenue while in
  debt, borrowed funds to the reserve (agent-only, capped, cash-limited), reserve still cannot invest,
  exercise still repays after spending.
- **Scenario**: the full weekend journey end to end.

TypeScript tests (`pnpm test:ts`, 23) cover the Tokenized Stocks service (pagination, missing
metadata, missing/zero/stale NAV, pauses, multiplier changes, API and network errors, the live record
shape) and integer money math that mirrors the contracts.

End-to-end: `pnpm demo:run` was executed twice on a local fork of Base Sepolia (Anvil, chain 84532):
all steps confirmed, both rejection proofs reverted onchain, and the reset made the run repeatable.

## Design choices that matter

- **No oracle in settlement.** The put pays a fixed strike; no price feed can be manipulated to change it.
- **No price-based liquidation.** Recovery happens only after a missed maturity, by exercising the put.
- **Checks-effects-interactions + ReentrancyGuard** on every state-changing external function; `SafeERC20` everywhere.
- **Full-collateral check by balance delta** on put writing; exact delivery check on exercise.
- **The pool reads protected value from the vault**, which derives it from the put contract.
- **Bounded governance parameters** (LTV ≤ 80%, APR ≤ 50%, split bounds).
- **Ownable2Step**: ownership can move to a multisig or timelock.
- **Secrets**: keys live only in `.env` (git-ignored) and server-side code; the browser never sees a
  private key. The UI never prints secrets; `check:env` prints addresses only.

## Known limitations

1. **Unaudited** code; no formal verification.
2. **Centralised testnet governance**: one owner key deploys, sets policy, provides liquidity and can
   reset the demo (including `governanceWithdraw` from the treasury). Production would use a multisig
   + timelock and remove the demo reset.
3. **Demo counterparty**: the option writer is a test wallet run by the operator. Collateral is real
   and locked onchain, but there is no open market for puts.
4. **Mock assets**: NVDA-DEMO and tUSD are mock tokens; the market price is operator-set.
5. **RevenueSplitter allocation is a separate transaction.** x402 settles with a plain token transfer,
   so the splitter cannot see the payer onchain. The server verifies the settlement receipt (a Transfer
   into the splitter) before the agent calls `allocate(settlementHash)`. Funds cannot be allocated twice
   because each allocation moves the whole balance out and each reference is single-use.
6. **One active put** per vault; renewal requires repaying first.
7. **Simple interest** and single-lender accounting in `CreditPool`; interest income is held for the owner.
8. **Demo API routes are unauthenticated** and meant for localhost. The agent key's authority is still
   bounded by the contracts, but anyone who can reach the server can trigger allowed agent actions and,
   if `ENABLE_DEMO_ADMIN=true`, the reset. Do not expose the dev server publicly without auth.
9. **Facilitator dependency**: x402 settlement relies on the public facilitator being up and
   accepting the tUSD asset. Failures are shown, never hidden.
10. **Official B20 stocks** are not used as collateral; their transfer policies and option compatibility
    were not verified.
