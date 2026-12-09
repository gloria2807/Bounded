# Hackathon submission — Bounded

> Nothing has been submitted on your behalf. Before submitting, open the **official** Stocks Maxxing
> Season page and confirm the current rules, track names, form fields and deadline. I could only find
> secondhand coverage: a December 5, 2026 submission deadline, three tracks with Agentic Stock Finance
> as the second, and one report that onchain traction counts for a large part of the score
> ([Crypto Briefing](https://cryptobriefing.com/base-tokenized-stock-builder-competition/),
> [Coinfomania](https://coinfomania.com/base-launches-stocks-maxxing-competition-with-100000/)).
> Your brief states testnet submissions are permitted; confirm on the official page.

## Project

**Name:** Bounded
**Tagline:** Protected working capital for autonomous agents.
**Track:** Agentic Stock Finance — primary fit 2.3 *Stock-backed working capital for agents*;
supporting fit 2.1 *Agents that earn their stock treasury* and 2.2 *Research-to-portfolio agents*.
**Network:** Base Sepolia testnet (chain 84532). Mock assets only.

## How it matches the track brief

| Brief (Agentic Stock Finance) | Bounded |
|---|---|
| 2.3 Stock collateral + a capped credit line | NVDA-DEMO in a vault, protected by a fully funded put; limit = protected value × 70%, enforced onchain |
| 2.3 Part of incoming revenue to repayment, keeping an operating reserve | RevenueSplitter: reserve first (20%), 50% to repayment while in debt (capped at the debt), rest to treasury |
| 2.3 Pay for compute before the next customer pays | Borrowed dollars move to the OperatingReserve (agent permission, capped) and pay an approved compute bill |
| 2.3 Track borrowing costs and collateral, flag rising risk | Interest, put expiry, maturity gap, collateral checks; borrowing paused on a price shock |
| 2.3 Show us: managing a financed position, repaying from revenue, reacting to a collateral drop within permissions | Cycle steps 6–12; over-limit request rejected onchain |
| 2.1 Paid in USDC through x402, operating costs first, user-set share of surplus into stocks | x402 in Circle test USDC to RevenueSplitter; reserve paid first; governance-set `investBps` earmarks revenue for stock |
| 2.1 Show us: a real payment funding a permitted stock purchase, a reserve the agent can't invest | `investRevenue()` spends only earmarked customer revenue (`fromRevenue = true`); reserve investment rejected onchain |
| 2.2 Sources, facts vs assumptions vs opinions, refuses what constraints can't meet | Cited research (Gemini or Claude); code-checked constraints; reject recommendation when the budget fails |

All payments, collateral and credit settle in Circle's test USDC on Base Sepolia. The position is
0.1 NVDA-DEMO so the demo runs on faucet-sized USDC; prices are realistic ($180, $160 strike).

## Description (short)

Bounded is an autonomous agent that sells stock research over x402, routes the revenue through
smart-contract rules into a reserve and a stock treasury, protects its stock with a fully
collateralised put, and borrows against the **protected** value instead of the market price. When a
simulated weekend crash hits, the agent pauses borrowing and exercises the put in real Base Sepolia
transactions, repaying its loan at the contractual floor. Every limit is enforced onchain; the agent
cannot change its own permissions.

## Problem

Agents that earn money will hold assets and need working capital. Market-value lending shrinks
credit during sudden declines, often when markets are closed and the borrower cannot act, forcing
sales at the worst price. And an AI with a treasury needs authority it provably cannot exceed.

## Solution

A **floor-backed credit line**: credit limit = covered quantity × put strike × 70%, counted only while
the put is valid, unexpired and fully funded, with loans required to mature 24h before the put
expires. Revenue, reserve, treasury, protection, credit and repayment are all separate contracts with
explicit permissions held in an onchain policy registry.

## Technical architecture

Foundry contracts (RevenueSplitter, OperatingReserve, TreasuryVault, MockStockToken,
MockStockMarket, CollateralisedPut, ProtectedCreditVault, CreditPool, AgentPolicyRegistry,
BoundedTesUSDC), a TypeScript agent (deterministic decision engine; Claude + web search for research
with Zod-validated output; executor that simulates, estimates, submits and confirms), and a Next.js
app with wagmi/viem. See docs/ARCHITECTURE.md.

## Base integrations

- **Base Sepolia** deployment of all contracts.
- **x402** (official v2 SDK, public facilitator): paid research settles straight into RevenueSplitter.
- **Base Tokenized Stocks API**: full paginated universe, metadata, NAV freshness, pauses, prospectus
  links, B20 multiplier-aware onchain reads on Base mainnet (read-only).
- **ERC-8021 Builder Codes** via `ox/erc8021` and viem `dataSuffix` on Bounded-generated transactions.
- **Base Account** + injected wallets via wagmi.

## Built during the competition

All of it: contracts, tests, agent, x402 service, UI, scripts and docs. The UI reuses the visual
design system from the author's earlier project (Recur); no code from other projects implements
Bounded's functionality.

## Working demo flow

Earn ($0.05 x402) → allocate (reserve first, then treasury) → research → invest the user-set share of
revenue in NVDA-DEMO → buy 0.1 NVDA-DEMO → buy $160 put ($16 locked) → $13 request rejected onchain →
borrow $8 → pay a $0.25 compute bill with borrowed funds → next payment repays the loan (50%) →
simulated $180→$145 → pause borrowing → exercise put (0.1 tokens out, $16 in, loan repaid) → reserve
investment rejected onchain. Repeatable via Reset.

## Contract addresses (Base Sepolia)

| Contract | Address |
|---|---|
| RevenueSplitter | [`0xDE23242d4E08fA3bCa4c39f14a0F9592E12EA550`](https://sepolia.basescan.org/address/0xDE23242d4E08fA3bCa4c39f14a0F9592E12EA550) |
| OperatingReserve | [`0x841Ac9f850AE88381e953397498BC0daf0D580E2`](https://sepolia.basescan.org/address/0x841Ac9f850AE88381e953397498BC0daf0D580E2) |
| TreasuryVault | [`0xaA33C12A0E658EC41024bACAE49e45568A1C6E3B`](https://sepolia.basescan.org/address/0xaA33C12A0E658EC41024bACAE49e45568A1C6E3B) |
| MockStockToken (NVDA-DEMO) | [`0xB4BD04a34535ab149BFe01B3a6faB137FC6FaCcC`](https://sepolia.basescan.org/address/0xB4BD04a34535ab149BFe01B3a6faB137FC6FaCcC) |
| MockStockMarket | [`0x6e4E180af9155238f6fFcb90Ae87ba1E41962FF4`](https://sepolia.basescan.org/address/0x6e4E180af9155238f6fFcb90Ae87ba1E41962FF4) |
| CollateralisedPut | [`0x782421A1ec0Db78f8781c6D7E11e9c2895088CDe`](https://sepolia.basescan.org/address/0x782421A1ec0Db78f8781c6D7E11e9c2895088CDe) |
| ProtectedCreditVault | [`0xf3f655043aF4053C53196C4D8FE489f15120D300`](https://sepolia.basescan.org/address/0xf3f655043aF4053C53196C4D8FE489f15120D300) |
| CreditPool | [`0x875A1245f9e75772d1fcf5d3360FEEE5685b06e6`](https://sepolia.basescan.org/address/0x875A1245f9e75772d1fcf5d3360FEEE5685b06e6) |
| AgentPolicyRegistry | [`0x3d59ffBbe7024B98a8B6443b154bc09c5B7aC073`](https://sepolia.basescan.org/address/0x3d59ffBbe7024B98a8B6443b154bc09c5B7aC073) |
| USDC (Circle, Base Sepolia) | [`0x036CbD53842c5426634e7929541eC2318f3dCF7e`](https://sepolia.basescan.org/address/0x036CbD53842c5426634e7929541eC2318f3dCF7e) |


## Key transactions (verified run in USDC, 2026-11-16)

Replace or add hashes from your recorded run.

| Step | Transaction |
|---|---|
| 1 · x402 payment ($0.05 USDC → RevenueSplitter) | [`0xff13ac6a…16cbb3`](https://sepolia.basescan.org/tx/0xff13ac6a83a054838d5eba06d9845e2eb124c780a6d170a1b7d320929716cbb3) |
| 2 · Allocation (reserve first, treasury, 50% earmarked) | [`0x98178007…19ea74`](https://sepolia.basescan.org/tx/0x98178007616991992bd78dc54217f4651ee048d721c26a2e15329d751519ea74) |
| 4 · Revenue-funded stock purchase ($0.02) | [`0x6827ad22…65ad27`](https://sepolia.basescan.org/tx/0x6827ad22d713be8dc09e877f73abf47e781a971d46f5eba7fcefe0e3c065ad27) |
| 5 · Buy 0.1 NVDA-DEMO ($18) | [`0x585f7e29…18cd6e`](https://sepolia.basescan.org/tx/0x585f7e2936c21f2648b0201a1fcb558a682e289f2448aa7c981aaeeb4d18cd6e) |
| 6 · Put written ($16 USDC locked) | [`0x907449e7…b7f1d6`](https://sepolia.basescan.org/tx/0x907449e7c6525ce9e2cf990efd3a70ad57892688e414f25853f0df021cb7f1d6) |
| 6 · Vault buys the put ($0.24) | [`0x920ac677…1dd331`](https://sepolia.basescan.org/tx/0x920ac677dd47adac241d1159bf937af5eff942c52960fab743f56168eb1dd331) |
| 7 · $13 request (reverted onchain) | [`0xaf37216f…252832`](https://sepolia.basescan.org/tx/0xaf37216f3b6d7b280f65183a7ca23232aaf4e06252efb4c1a2bf2e43c2252832) |
| 7 · Borrow $8 | [`0xf9263dba…fb0f24`](https://sepolia.basescan.org/tx/0xf9263dbaa5b43b3e8a28c96d2aa7f99b8aa7152e44e9767e2b51e9442efb0f24) |
| 8 · Borrowed USDC to operating reserve | [`0xcf823559…17c5ed`](https://sepolia.basescan.org/tx/0xcf8235590dad65842309a6c7bdd3321223ec247ea717df51714cbbb54d17c5ed) |
| 8 · $0.25 compute bill paid | [`0x5344a4ab…77f30d`](https://sepolia.basescan.org/tx/0x5344a4ab7df225d48e3b59c147c9cc7a6f6cdf023fe639d901b93ead5977f30d) |
| 9 · Second x402 payment | [`0xaef96f75…b9dbc0`](https://sepolia.basescan.org/tx/0xaef96f75ba02ec3f739d15989b6fbc09323185878f2972e7da088e8cdeb9dbc0) |
| 9 · Allocation repays $0.025 of the loan | [`0xbeb28b2d…d68993`](https://sepolia.basescan.org/tx/0xbeb28b2d1832507688e0dc8fa0564a06e4f5ac4ed6bdb65140ec0cbc12d68993) |
| 11 · Agent pauses borrowing | [`0x275ef209…af7f58`](https://sepolia.basescan.org/tx/0x275ef209ffcc34f85591db2749b8593ed048e9c067b69b84c5cb627e78af7f58) |
| 12 · Put exercise: 0.1 NVDA-DEMO out, $16 in, $7.98 repaid | [`0x328cbb69…730a8d`](https://sepolia.basescan.org/tx/0x328cbb69946741f1f4735f56ee1c4334cec495ae611da74c91eb4c74ee730a8d) |
| 13 · Reserve investment attempt (reverted onchain) | [`0x0b4e371e…f2fffb`](https://sepolia.basescan.org/tx/0x0b4e371e5ee9f4524b2c6aceb028521feda434a256aad6775763f50b5ef2fffb) |

## Links

- Demo video: _VIDEO_URL_
- Repository: _REPO_URL_
- X post: _X_POST_URL_

## Disclosures

Testnet only. NVDA-DEMO and USDC are mock tokens with no value; NVDA-DEMO is not NVIDIA stock or a
Coinbase tokenized stock. The weekend price path is simulated. Contracts are unaudited. No affiliation
with or endorsement by Base or Coinbase.

## X post checklist

- [ ] Video attached (≤ 3 min) or linked.
- [ ] Tags **@buildonbase**.
- [ ] One-line pitch: "Bounded: an AI agent that earns via x402, protects its stock treasury with fully funded puts, and borrows against the floor, not the price. Built on Base Sepolia."
- [ ] Says testnet and mock assets.
- [ ] Links the repo.
- [ ] No claims of partnership or endorsement; none of: "zero risk", "guaranteed", "real NVIDIA shares", "audited".

Draft:

> Bounded: protected working capital for autonomous agents. It sells research over x402, routes revenue through onchain rules, protects its stock treasury with a fully collateralised put, and borrows against the protected floor. Weekend crash? It exercises and repays. Base Sepolia testnet, mock assets. @buildonbase [video] [repo]

## Submission checklist

- [ ] Official rules re-read; track = Agentic Stock Finance.
- [x] Contracts deployed and addresses filled in.
- [ ] Demo recorded per DEMO_SCRIPT.md; transaction hashes filled in.
- [ ] Repository public with README and docs.
- [ ] X post published with the video, tagging @buildonbase.
- [ ] Official submission form completed before the deadline (reported as December 5, 2026).
