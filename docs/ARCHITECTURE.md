# Architecture

## Components

```
                ┌──────────────────────────── apps/web (Next.js 16) ─────────────────────────────┐
 Browser ──────►│ Pages (Recur design system)        API routes                                   │
 (wagmi/viem,   │ Overview Research Treasury         /api/state      live onchain state            │
  Base Account  │ Protection Credit Activity Demo    /api/activity   decoded logs + agent journal  │
  or extension) │ Stock universe  Setup              /api/research/report   ◄── x402 paywall       │
                │                                    /api/agent/[action]    agent actions          │
                │                                    /api/demo/pay|reset    demo customer / reset  │
                │                                    /api/stocks[/addr]     Base Tokenized Stocks  │
                └──────────────┬──────────────────────────────────┬──────────────────────────────┘
                               │                                  │
                  packages/agent (server only)          packages/shared (isomorphic)
                  state.ts     read all contracts       money.ts   bigint money math
                  decision.ts  deterministic rules      stocks.ts  TokenizedStockService + B20 reader
                  research.ts  Claude + web search /    scenario.ts simulated weekend
                               labelled fixtures        abis.ts    generated from Foundry
                  executor.ts  simulate→gas→send→receipt errors.ts  revert → plain English
                  actions.ts   one function per step
                  journal.ts   offchain decision log
                               │
                               ▼
       Base Sepolia (84532): RevenueSplitter · OperatingReserve · TreasuryVault · MockStockToken ·
       MockStockMarket · CollateralisedPut · ProtectedCreditVault · CreditPool · AgentPolicyRegistry ·
       BoundedTestUSD
                               ▲
       x402 facilitator (https://x402.org/facilitator) settles EIP-3009 payments into RevenueSplitter
```

## Data boundaries (what is authoritative)

| Layer | Source | Used for |
|---|---|---|
| 1. Onchain financial state | Contracts on Base Sepolia, read live (`state.ts`) | Balances, collateral, debt, permissions, tx status. **Authoritative.** |
| 2. Offchain research | `research.ts` (Claude with web search, or fixtures) | Reports only. Never authorises anything. |
| 3. Market/reference data | Base Tokenized Stocks API (`stocks.ts`) | Read-only reference view. Never in calculations. |
| 4. Simulated demo data | `scenario.ts` | The weekend price path. Labelled everywhere. |
| 5. UI presentation | `apps/web` | Formats bigints as strings; never computes balances. |

The agent journal (`.data/journal.json`) records what the agent researched and decided. Every
"blockchain" statement in it is written only after a transaction receipt is read; the UI links every
hash to BaseScan.

## Contracts

| Contract | Responsibility |
|---|---|
| `AgentPolicyRegistry` | Agent address, permission bitmask, per-transaction limits, borrowing pause. Ownable2Step (multisig/timelock-ready). |
| `RevenueSplitter` | x402 `payTo`. `allocate(ref)` splits its balance: 20% reserve / 50% repayment (if debt) / rest treasury. One-time refs. |
| `OperatingReserve` | Pays approved expense categories to approved payees under caps. Investment and collateral contracts permanently blocked. |
| `TreasuryVault` | Holds dollars and NVDA-DEMO; buys via MockStockMarket; records acquisitions; moves stock/premium budget only to the credit vault. |
| `MockStockToken` | NVDA-DEMO, labelled mock ERC-20 with B20-style multiplier reads. |
| `MockStockMarket` | Fixed test-price desk. Not a DEX. |
| `CollateralisedPut` | Fully collateralised, physically settled puts. Writer locks Q×K at write time. |
| `ProtectedCreditVault` | Holds protected stock + put; computes protected value; borrows, repays, exercises with debt-first routing. |
| `CreditPool` | Lends against protected value × LTV; enforces maturity buffer; interest-first repayment; default + recovery. |
| `BoundedTestUSD` | 6-decimal test dollar with EIP-3009 (see "Why tUSD" below). |

## Transaction pipeline (agent)

`actions.ts` → read state → build the three-stage record → `executor.executeWrite`:
1. `simulateContract` with the agent account (the contract itself checks permissions, balances, limits, expiry)
2. `estimateContractGas` (+20%)
3. `writeContract` from a viem wallet client carrying the ERC-8021 `dataSuffix`
4. `waitForTransactionReceipt`
5. re-read state, record hash, block and gas in the journal

If simulation fails, nothing is sent and the decoded revert is explained in plain English
(`errors.ts`). For the two "prove the limits" actions, `submitExpectingRevert` deliberately sends the
transaction with a fixed gas limit so the rejection is recorded onchain.

## Providers chosen (Builder Stack review)

| Need | Choice | Why |
|---|---|---|
| RPC | Public `https://sepolia.base.org` for reads and writes; PublicNode for event logs | sepolia.base.org limits `eth_getLogs` to 200 blocks; PublicNode allows 50,000. Both configurable. |
| Wallets (user) | wagmi + viem with injected wallets and Base Account (`@base-org/account`) | Base-recommended stack; no keys in the browser. Telemetry disabled. |
| Wallets (agent) | Local viem signer from a test-only key, authority limited by `AgentPolicyRegistry` | Restrictions are enforced onchain, so they hold regardless of wallet vendor. CDP Server Wallets would be a drop-in for key custody in production; not required to prove the mechanism. |
| Payments | Official x402 v2 SDK (`@x402/next`, `@x402/fetch`, `@x402/evm`) + public facilitator | Required by the brief; `withX402` only settles after a successful handler and only releases the body after settlement. |
| Attribution | ERC-8021 Builder Codes via `ox/erc8021` `Attribution.toDataSuffix` + viem `dataSuffix` | The documented method. |
| Revenue splitting | Custom `RevenueSplitter`, not 0xSplits | The split depends on live debt (repayment share only while debt exists, capped at the debt) and must call `CreditPool.repay`. 0xSplits distributes fixed shares and cannot express this rule. |
| Eligibility | Base Verify not used | No eligibility requirement in this testnet demo. Builder Codes = attribution; Base Verify = user attributes. |
| Research LLM | Gemini (`GEMINI_MODEL`, default `gemini-flash-latest`) or Claude, behind one provider interface | Gemini uses Google Search grounding when the key's quota allows it, otherwise sources retrieved by the server from public news feeds (NVIDIA newsroom, Google News RSS). Either way the model may cite only retrieved URLs. Labelled fixtures when no key. |

## Settlement in Circle USDC

Every dollar in Bounded is **Circle's test USDC on Base Sepolia**
(`0x036CbD53842c5426634e7929541eC2318f3dCF7e`): x402 payments, revenue splits, the treasury, the
writer's put collateral, the lending pool and repayments. x402 uses USDC's native EIP-3009
`transferWithAuthorization`, priced as `"$0.05"` with the SDK's default Base Sepolia asset, settled by
the public facilitator straight into RevenueSplitter.

Public faucets give 20 test USDC per claim, so the position is **0.1 NVDA-DEMO**. Prices are unchanged
($180 → $145, $160 strike); every dollar amount is 1/100th of a 10-share position: $16 protected,
$11.20 limit, $8 loan, $0.25 compute bill. The contracts are amount-agnostic.

Reset (`pnpm demo:reset`) can't mint USDC, so it rebalances: it collects loose USDC (market proceeds,
vault cash, treasury excess, the lender's spare liquidity, wallet excess) into the governance wallet and
restores each starting balance (treasury $20, pool $10, writer $16.50, customer $0.50). Each run consumes
only the compute bill and a few cents; if the governance wallet runs short, Reset says exactly how much
to claim from https://faucet.circle.com.

`BoundedTestUSD` (6-decimal EIP-3009 test dollar) remains for local tests and as a fallback
(`USD_TOKEN_MODE=mock pnpm deploy:sepolia`). The previous tUSD deployments are archived in
`deployments/archive/`.
