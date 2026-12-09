# Demo checklist

## The day before

- [ ] `pnpm test` passes (103 contract + 23 TypeScript tests).
- [ ] Contracts deployed: `deployments/84532.json` exists; Setup page rows 1–4 green.
- [ ] Operator wallet ≥ 0.001 ETH; run `pnpm fund:agent` so the agent and writer have gas.
- [ ] Optional: `BUILDER_CODE` set; optional: `ANTHROPIC_API_KEY` set and one live report bought.
- [ ] Rehearse once: `pnpm demo:run` completes with every step CONFIRMED and the two rejections REVERTED.
- [ ] Stock universe page loads (if not, fix DNS; see SETUP.md troubleshooting).

## 15 minutes before recording

- [ ] `pnpm dev` running; open http://localhost:3000/setup — all required rows green.
- [ ] Click **Reset** on the Run cycle page and wait for "Reset confirmed".
- [ ] Run cycle page shows step 1 as current; Overview shows debt $0.00, treasury $20.00, borrowing open.
- [ ] Close other tabs; hide bookmarks; browser zoom 100%; window ~1440×900.
- [ ] Second tab open on https://sepolia.basescan.org.
- [ ] Terminal ready with `pnpm demo:run` as backup (do not show `.env`).
- [ ] Notifications off.

## Transactions that happen during the recording

| Step | Transactions |
|---|---|
| 1 Earn | 1 settlement (submitted by the x402 facilitator) |
| 2 Allocate | `RevenueSplitter.allocate` (reserve, treasury; 50% of treasury share earmarked for stock) |
| 4 Invest revenue | `TreasuryVault.investRevenue` |
| 5 Buy | `TreasuryVault.buyStock` |
| 6 Protect | `moveStockToCreditVault`, `moveUsdToCreditVault`, `approve` (first run only), `writePut` (writer), `buyProtection` |
| 7 Borrow | `borrow($13)` **reverted**, `borrow($8)` |
| 8 Spend | `fundOperatingReserve($25)`, `payExpense` (compute) |
| 9 Earn & repay | 1 settlement, `allocate` (50% to loan repayment) |
| 11 Respond | `pauseBorrowing` |
| 12 Recover | `exercisePut` (internally: put exercise, repay, treasury fund) |
| 13 Result | `payExpense` to market **reverted**, `borrow($13)` **reverted** (paused) |

Steps 3 and 10 send no transaction (research and the simulated price).

- [ ] Within 30 minutes of recording: Research → **Run research** once (warms the live report cache).

## After recording

- [ ] Copy 3–5 transaction hashes (payment, put, borrow, exercise, a reverted one) into HACKATHON_SUBMISSION.md.
- [ ] Fill the contract address table in DEPLOYMENT.md from `deployments/84532.json`.
