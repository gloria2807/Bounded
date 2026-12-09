# Financial mechanics

All amounts are integers. Dollars are Circle test USDC with 6 decimals (`16_000_000` = $16.00). NVDA-DEMO uses 18
decimals. Prices and strikes are dollar base units per **one whole token**. No JavaScript `number` is
used for any balance, collateral, debt, premium, LTV or split; the TypeScript helpers in
`packages/shared/src/money.ts` mirror the Solidity formulas and are unit-tested against them.

## 1. Revenue split (RevenueSplitter)

```
toReserve   = floor(amount × reserveBps / 10_000)                 reserveBps = 2_000
repayTarget = debt > 0 ? floor(amount × repaymentBps / 10_000) : 0 repaymentBps = 5_000
toRepayment = min(repayTarget, debt)
toTreasury  = amount − toReserve − toRepayment                     (receives all rounding dust)
```

| $0.05 payment | Reserve | Repayment | Treasury |
|---|---|---|---|
| No debt | $0.01 | $0.00 | $0.04 |
| With $8 debt | $0.01 | $0.025 | $0.015 |
| 7 base units, with debt | 1 | 3 | 3 |

Bounds: reserve 10–50%, repayment ≤ 70%, sum ≤ 100%. Only governance can change them. Each
allocation uses a unique reference (the x402 settlement hash) and moves all funds out, so revenue can
never be allocated twice.

## 1b. User-set share of revenue into stock (TreasuryVault)

Governance (the user) sets `investBps` (0–100%). Only money arriving **from the RevenueSplitter**
counts as revenue; seed capital and exercise surplus do not.

```
earmark          = floor(treasuryShareOfPayment × investBps / 10_000)
revenueToInvest += earmark
investRevenue():  stockAmount = floor(revenueToInvest × 1e18 / price)
                  cost        = ceil(stockAmount × price / 1e18)  ≤ revenueToInvest  (enforced)
                  revenueToInvest −= cost
```

With 50%: a $0.05 payment and no debt sends $0.04 to the treasury, earmarks $0.02, and
`investRevenue()` buys 0.000111 NVDA-DEMO at $180 for ≤ $0.02. The acquisition is recorded with
`fromRevenue = true`, so "a real payment funding a permitted stock purchase" is visible onchain.

## 1c. Repaying from revenue

While a loan is open, every allocation sends `repaymentBps` (50%) of the payment to
`CreditPool.repay`, capped at the debt, after the reserve's share. A $0.05 payment with $8 owed:
reserve $0.01, repayment $0.025 (interest first, then principal), treasury $0.015 (of which $0.0075
earmarked for stock).

## 1d. Spending borrowed working capital

`ProtectedCreditVault.fundOperatingReserve(amount)` (agent permission `PERM_DRAW_WORKING_CAPITAL`,
capped by the agent's `maxTreasuryTransfer`, $100) moves borrowed dollars to the OperatingReserve. The
reserve can then only pay approved categories to approved payees: here a $0.25 compute bill
(category cap $50). Stock collateral never moves; the debt is unchanged until repaid.

## 2. Put collateral (CollateralisedPut)

```
requiredCollateral = ceil(quantity × strike / 1e18)    0.1 × $160 = $16
```
Rounded **up** so the writer always locks at least Q × K. The writer's transfer either delivers the
full amount or the whole `writePut` reverts: an undercollateralised put cannot exist.

Exercise is one atomic transaction: holder → writer `quantity` tokens; contract → holder
`collateral` dollars. No oracle. The status changes to Exercised before any transfer (no double
exercise), and the function is `nonReentrant`.

## 3. Protected value and credit limit

```
covered         = min(put.quantity, stock held by the vault)
protectedValue  = put valid ? floor(covered × strike / 1e18) : 0
creditLimit     = floor(floor(protectedValue × maxLtvBps / 10_000) × (10_000 − haircutBps) / 10_000)
availableCredit = borrowingPaused ? 0 : min(creditLimit − debt, pool liquidity)
```

"Valid" means: status Active, held by this vault, `now < expiry`, collateral ≥ required, and the put
contract's balance covers all locked collateral. Uncovered stock, expired, unpurchased or
undercollateralised puts all count as zero.

Scenario: protected value 0.1 × $160 = **$16**; × 70% = **$11.20** limit. The agent asks for
$13 → `ExceedsCreditLimit(13, 11.20, 11.20)` onchain. It borrows **$8**.

The 70% LTV is itself the conservative haircut on the protected floor; `haircutBps` (default 0) adds
an optional extra haircut (e.g. 10% → limit $10.08). Governance cannot set LTV above 80%.

## 4. Loan maturity rule

```
maturity > now
maturity ≤ now + maxLoanDuration                (14 days on testnet)
maturity + maturityBuffer ≤ put expiry          (buffer 24 hours)
```
Demo: put expires in 7 days, loan matures in 3 days. A loan that would end within 24 hours of
expiry is rejected with `LoanOutlivesProtection`. This leaves a window in which a defaulted loan can
still be recovered by exercising a valid put.

## 5. Interest and repayment priority

Simple interest: `interest = floor(principal × aprBps × seconds / (10_000 × 365 days))`, APR 8%.
$8 for one day accrues about $0.00175.

Every repayment, from any source, applies in one order:
1. accrued interest
2. principal
3. anything left over stays with the payer (exercise surplus goes to the treasury)

## 6. Weekend stress test (prices simulated, settlement real)

| | Friday $180 | Saturday $145 |
|---|---|---|
| Market value of 0.1 tokens | $18 | $14.50 |
| Conventional 50% LTV limit | $9 | **$7.25** (an $8 loan is now over limit) |
| Bounded protected value | $16 | $16 |
| Bounded limit (70%) | $11.20 | $11.20 |

Exercise at $145 simulated: deliver 0.1 NVDA-DEMO, receive $16. Repay interest then principal
($7.98 after the revenue repayment). Surplus ≈ $8.03 to treasury. Selling at the simulated market would
have realised only $14.50.

The conventional comparison is illustrative. No external protocol was used or liquidated.

## 7. What can still go wrong (honest limits)

- **Expiry**: protection ends at expiry; after that the position is unprotected and credit capacity is zero.
- **Counterparty**: covered here by full collateral locked onchain, but only for that put's terms.
- **Custody**: the vault must hold the stock to exercise; governance can withdraw it only when no debt remains.
- **Transfer restrictions**: real B20 stocks can block transfers by policy; an approval does not guarantee a transfer.
- **Costs**: the premium ($0.24) and interest reduce returns.
- **Smart-contract risk**: unaudited code.
