# Bounded

**Protected working capital for autonomous agents.**

Bounded is an autonomous financial agent that earns revenue through paid stock research, builds a tokenized-stock treasury, protects its holdings with fully collateralised put options and borrows working capital against their **protected** value. Revenue is allocated by smart-contract rules. The agent can research, invest, protect, borrow and repay, but it cannot exceed the authority granted to it.

> Base Sepolia testnet only (chain 84532). Test dollars and NVDA-DEMO are mock assets with no value. NVDA-DEMO is not NVIDIA stock, not a Coinbase tokenized stock and not a security. Not affiliated with or endorsed by Base or Coinbase. Contracts are unaudited.

## The idea in one paragraph

Ordinary stock-backed credit sizes the loan from today's market price, so a sudden drop shrinks the credit line exactly when you need it. Bounded sizes credit from the value of stock that is covered by a **valid, fully funded put option**: `protected value = covered quantity × strike`, then applies a 70% LTV. The put's writer has already locked the full strike amount, so the agent can always exit at the floor, even over a weekend when markets are closed. Loans must mature before the put expires.

## The loop

```
USEFUL WORK → REVENUE → OPERATING RESERVE → STOCK TREASURY → PROTECTION → CREDIT → REPAYMENT
 x402 report   RevenueSplitter  20% reserve   buy NVDA-DEMO    $160 put     $8      exercise repays
 ($0.05)       (contract splits)               (TreasuryVault)  fully funded  of $11.20  interest → principal
```

## What is real and what is simulated

| Real (Base Sepolia transactions) | Simulated (always labelled) |
|---|---|
| x402 payment settlement into RevenueSplitter | The weekend price path $180 → $145 |
| Revenue allocation, stock purchase, put write/purchase | The "market closed" status in the scenario |
| Borrowing, the rejected $13 request, pause, exercise, repayment | The conventional 50% LTV comparison |
| The rejected attempt to invest the operating reserve | |

The official Base Tokenized Stocks API is integrated as a separate, read-only discovery and metadata service (358 live assets at the time of writing). It is never used for Bounded's financial calculations.

## Quick start

You need Node 20+, pnpm and Foundry. Beginners: follow **[docs/SETUP.md](docs/SETUP.md)**, which explains every step.

```bash
pnpm install
```

```bash
pnpm setup:wallets
```

```bash
pnpm test
```

```bash
pnpm deploy:sepolia
```

```bash
pnpm dev
```

Then open http://localhost:3000/cycle.

## Scripts

| Command | What it does |
|---|---|
| `pnpm setup:wallets` | Creates four fresh test-only wallets in `.env` (prints addresses only) |
| `pnpm check:env` | Shows what is configured, never secrets |
| `pnpm contracts:build` / `pnpm contracts:test` | Foundry build / 103 contract tests |
| `pnpm test` | Contract tests + TypeScript tests |
| `pnpm deploy:sepolia` | Deploys and wires all contracts, funds agent gas, exports ABIs |
| `pnpm fund:agent` | Tops up agent and writer gas |
| `pnpm dev` | Runs the app at http://localhost:3000 |
| `pnpm x402:client` | Buys one report over real x402 from the running app |
| `pnpm demo:run` | Runs the whole loop headlessly with BaseScan links (rehearsal / backup) |
| `pnpm demo:reset` | Resets the testnet demo to the Friday starting point |

## Repository

```
contracts/            Foundry: 10 contracts, 87 tests, deploy script
packages/shared/      Integer money math, chain config, ABIs, TokenizedStockService, scenario
packages/agent/       The agent: state reader, decision engine, research, executor, journal
apps/web/             Next.js app (UI + API routes + x402 paywall), Recur design system
scripts/              Operator scripts listed above
deployments/          Deployment manifest (84532.json once deployed) and ABI JSON
docs/                 Architecture, mechanics, security, setup, demo script, submission
```

## Documentation

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, data boundaries, providers chosen
- [FINANCIAL_MECHANICS.md](docs/FINANCIAL_MECHANICS.md) — every formula with worked numbers
- [TOKENIZED_STOCKS_INTEGRATION.md](docs/TOKENIZED_STOCKS_INTEGRATION.md) — Base API + B20
- [AGENT_PERMISSIONS.md](docs/AGENT_PERMISSIONS.md) — what the agent can and cannot do
- [SECURITY.md](docs/SECURITY.md) — tests, limitations, threat notes
- [SETUP.md](docs/SETUP.md) — beginner guide, one step at a time
- [DEPLOYMENT.md](docs/DEPLOYMENT.md) — deploying and verifying
- [DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) — 3-minute video narration and shot list
- [DEMO_CHECKLIST.md](docs/DEMO_CHECKLIST.md) — before you record
- [HACKATHON_SUBMISSION.md](docs/HACKATHON_SUBMISSION.md) — submission text and checklists
