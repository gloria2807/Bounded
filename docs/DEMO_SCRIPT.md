# Three-minute demo script

Audience: judges who have never used Web3. Goal: show the financial loop, mapped to the brief's
"Show us" lines for **2.3 Stock-backed working capital** (main) and **2.1 Agents that earn their stock
treasury** (supporting).

| Brief says "Show us…" | Where it happens |
|---|---|
| 2.1 a real payment funding a permitted stock purchase | Steps 1, 2, 4 (x402 → split → revenue-funded buy) |
| 2.1 clear allocation rules and a reserve the agent can't invest | Step 2 + Treasury policy card + step 13 rejection |
| 2.1 a user-set share of surplus into stocks, operating costs first | Revenue policy card (reserve first, invest share) |
| 2.3 an agent managing a financed position | Steps 6–8 (protect, borrow, spend on compute) |
| 2.3 repaying from revenue | Step 9 (half of the next payment repays the loan) |
| 2.3 reacting to a collateral drop within its permissions | Steps 10–12 + rejected $13 request |

## Before recording

Complete **DEMO_CHECKLIST.md**: contracts deployed, **Reset** confirmed, app running, one live
research report warmed (Research → Run research), browser at 1440×900, BaseScan open in a second tab.

Record in one take but cut waiting time in the edit. Never fake a confirmation: each cut must end on the
real confirmed state. **Simulated:** only the weekend price path ($180 → $145) and "market closed"
(purple, labelled). **Real:** everything else, on Base Sepolia, in Circle test USDC. The position is 0.1 NVDA-DEMO so the
demo runs on faucet-sized USDC; prices are realistic ($180, $160 strike).

---

## 0:00–0:20 — The problem

**Screen:** Overview.

> "Agents can now earn money. But they need cash before the next customer pays — for compute, for data.
> Borrow against stocks the normal way, and the credit line shrinks the moment the price drops — often
> over a weekend, when nobody can trade."

## 0:20–0:35 — Bounded

**Screen:** Overview → the **Positions** table. Move down the rows (Treasury, Protected vault, Operating
reserve, Revenue splitter); point at the Base Sepolia badge and a contract chip.

> "Bounded is an agent that earns from research, keeps a reserve it can't invest, builds a stock
> treasury, and borrows against a protected floor instead of the market price. Every rule lives in
> contracts the agent can't change."

## 0:35–1:05 — Earn, allocate, invest (2.1)

**Screen:** Run cycle → step 1. Click **Pay as test customer**.

> "A customer buys a research report for five cents in USDC. Real x402: HTTP 402, a signed USDC payment,
> settled on Base, and only then the report."

Step 2: click **Verify and allocate**.

> "The splitter pays the operating reserve first, then the treasury."

Step 4: click **Invest $0.02**. Briefly show Treasury → Revenue policy card.

> "I set half of treasury revenue to go into stock. The agent buys with exactly what customers paid in —
> the contract won't let it spend a cent more."

## 1:05–1:25 — Research, buy, protect

Step 3: glance at facts and sources. Step 5: **Buy 0.1 NVDA-DEMO**. Step 6: **Buy the put**.

> "Sourced research, then the position: 0.1 NVDA-DEMO, a clearly labelled mock stock. And a put — the
> right to sell it at 160. The writer has to lock the full $16 first."

## 1:25–1:55 — Working capital, repaid from revenue (2.3)

Step 7: **Request $13** (rejected), then **Borrow $8**.

> "Credit is 70% of the protected floor: $11.20. Ask for $13 — the contract rejects it. Borrow $8."

Step 8: **Pay $0.25 compute bill**.

> "A compute bill is due before the next customer pays. The loan covers it — through the operating
> reserve, the only place borrowed cash can go."

Step 9: **Pay as test customer**, then **Allocate and repay**.

> "The next customer pays. With debt open, half of that revenue goes straight to repaying the loan."

## 1:55–2:30 — Collateral drop and recovery

Step 10: **Play weekend**, then **Send $145 to the agent**.

> "Simulated weekend: the stock falls from 180 to 145 while markets are closed. A 50% market-value loan
> would now be over its limit."

Step 11: point at the green checks, click **Pause borrowing**.

> "The agent checks the chain: the put is valid, funded, and outlasts the loan. Its limit hasn't moved.
> It pauses new borrowing anyway."

Step 12: **Exercise and repay**.

> "Then it exercises: the tokens out, $16 in, the loan repaid interest-first, the rest back to the
> treasury. No forced sale at 145."

## 2:30–2:50 — Prove the limits

Step 13: **Invest the operating reserve**, then open the reverted transaction on BaseScan.

> "Try to invest the operating reserve — rejected onchain. The agent can act, but only inside the
> rules."

## 2:50–3:00 — Close

**Screen:** Step 13 results and transaction table.

> "Revenue, reserve, stock, protection, credit, repayment — every step a verifiable transaction on Base.
> Puts expire and cost a premium, and this is unaudited testnet code. Bounded: working capital with a
> floor, authority with a boundary."

---

## Backup plans

| If… | Do this |
|---|---|
| The facilitator fails to settle | Show the real error (honesty), then an earlier settlement in Activity → Onchain ("x402 payment received"). |
| Research is slow | It was warmed beforehand; cached reports return in ~2 s with a fresh recommendation. |
| The RPC is slow | Switch `BASE_SEPOLIA_RPC_URL` to a CDP Node URL and restart `pnpm dev`. |
| The UI misbehaves | `pnpm demo:run` prints the same three-stage records with BaseScan links. |
| The state is half-finished | **Reset** (30–90 s), start again. |

## Final recording check

- [ ] Every simulated value on screen is purple and labelled.
- [ ] None of: "zero risk", "guaranteed", "impossible to liquidate", "audited", "real NVIDIA shares".
- [ ] BaseScan shown once for a confirmed tx and once for a reverted tx.
- [ ] The testnet notice is visible once (sidebar).
- [ ] Video ≤ 3:00, no secrets or `.env` on screen.
