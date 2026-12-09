# Deployment

## Status

| Network | Status |
|---|---|
| Base Sepolia (84532) | **Deployed (v3, Circle USDC)** 2026-11-16 at block 59429047. Manifest: `deployments/84532.json`. |
| Base mainnet | Not deployed, by design. |

v3 settles everything in Circle's test USDC. Earlier deployments (v1 and v2, both on the tUSD test dollar) are
archived in `deployments/archive/`.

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

Roles: owner `0x613D0D89e08aa417B7D2e5761A3909f0DEF5CC57`, agent `0x5056e2dbCa3093C0BA386Ff82f0AA263625554f0`, option writer `0x838Ab7A2123DA238895E7757cDe9f49A5213109B`,
customer `0xfA86a5E3335cce6c01615b276d60aC0334BCc0fE`, compute vendor (test address nobody controls) `0xF564FC269A5574F3caf47E562828614EF65347E6`.

Funding: 60 test USDC from https://faucet.circle.com (20 per address); gas bridged from Ethereum Sepolia
with `pnpm bridge:sepolia` ([deposit](https://sepolia.etherscan.io/tx/0x81d26d1426c7d403654e3d84892268b21d1c22e0d8c3f0bc3978da1d98f0419d)).

## Verified 13-step run on Base Sepolia, in USDC (2026-11-16)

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

Checked onchain afterwards: the x402 settlement is a `transferWithAuthorization` on the USDC contract
emitting `Transfer(customer → RevenueSplitter, 50000)`; both rejections have status `false`; debt 0.
Every agent and writer transaction carries the ERC-8021 Builder Code suffix.

## What `pnpm deploy:sepolia` does

1. Checks the RPC is chain 84532 and the operator has ≥ 0.0015 ETH (and USDC from the Circle faucet).
2. Runs `forge script script/Deploy.s.sol:Deploy --broadcast --slow` with:
   `DEPLOYER_PRIVATE_KEY` (owner), `AGENT_ADDRESS`, `WRITER_ADDRESS`, `CUSTOMER_ADDRESS`.
3. The script uses Circle USDC (or deploys tUSD with `USD_TOKEN_MODE=mock`) and deploys NVDA-DEMO, then the registry,
   market ($180 test price), treasury, put contract, vault, pool (70% LTV, 8% APR, 24h buffer, 14-day
   max loan), reserve and splitter (20%/50%); wires them; blocks investment destinations for the
   reserve; approves the data-expense payee; mints 1,000 NVDA-DEMO to the market. With USDC, the TS script
   then seeds from the operator's USDC via Reset (treasury $20, pool $10, writer $16.50, customer $0.50).
4. Writes `deployments/84532.json` (addresses, roles, block, mode).
5. Sends 0.0006 ETH gas to the agent and 0.0003 ETH to the writer.
6. Wires the v2 rules: `vault.setOperatingReserve`, `treasury.setRevenueSource(splitter)`,
   `treasury.setInvestBps(5000)`, a $50 compute expense category and its payee.
7. Exports ABIs to `packages/shared/src/abis.ts` and `deployments/abi/*.json`.

Foundry also records every deployment transaction in `contracts/broadcast/Deploy.s.sol/84532/run-latest.json`
(transaction hashes for the record).

## Verifying source on BaseScan

Get an Etherscan API key (Etherscan v2 keys work for Base Sepolia) and set `BASESCAN_API_KEY` in
`.env` before deploying; the script adds `--verify`. To verify later:

```bash
cd contracts && forge verify-contract <address> src/CreditPool.sol:CreditPool --chain 84532 --watch
```

(constructor arguments are required for most contracts; see `run-latest.json`.)

## Builder Codes

Runtime transactions from the server-side signers (agent, writer, operator) carry the ERC-8021
`dataSuffix` when `BUILDER_CODE` is set; browser transactions (tUSD faucet) pass `dataSuffix` per call
as Base's wagmi guide requires. Deployment transactions sent by `forge script` do not carry it.
x402 settlements are submitted by the facilitator, not by Bounded, so they are not attributed.

## Redeploying

Running `pnpm deploy:sepolia` again deploys a fresh, independent set and overwrites the manifest.
The previous contracts stay on chain. Clear `.data/` to start the agent journal fresh.
