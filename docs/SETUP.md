# Setup guide (for people new to Web3)

Do these steps in order. Each one says what it does, what to do and what success looks like.
You never need to paste a private key into a chat, a website or a form.

## Words you will see

| Word | Meaning |
|---|---|
| **Wallet** | An app or file that holds a secret key and uses it to sign actions. Whoever has the key controls the wallet. |
| **Testnet** | A practice copy of a blockchain. Coins on it are free and worthless. Bounded uses **Base Sepolia** (chain id 84532). |
| **Test ETH** | Free Base Sepolia ETH from a "faucet". Pays transaction fees. |
| **Gas** | The small fee (in ETH) for every transaction. On Base Sepolia it is fractions of a cent of test ETH. |
| **Test USDC** | Circle's USDC on the Base Sepolia test network. Free from Circle's faucet; worthless. |
| **Smart contract** | A program on the blockchain. Bounded's rules (splits, limits, the put) live in contracts the agent cannot change. |
| **Transaction** | A signed instruction sent to the blockchain, e.g. "buy 10 NVDA-DEMO". |
| **Transaction hash** | The unique ID of a transaction (`0x…`). Paste it into BaseScan to see what happened. |
| **BaseScan** | A public website showing everything on Base Sepolia: https://sepolia.basescan.org |
| **Token approval** | Permission for a contract to move some of your tokens. It does not guarantee a transfer will succeed. |
| **Collateral** | Something pledged so a lender can be repaid if the borrower does not pay. |
| **Put option** | The right (not obligation) to sell something at a fixed price (the **strike**) until an expiry date. |
| **Credit limit** | The most that may be borrowed. Bounded's is 70% of the **protected** value. |

## Step 1 — Install the tools (one time)

1. **Node.js 20 or newer**: https://nodejs.org → download the "LTS" installer → run it.
2. **pnpm**: open a terminal (on Windows: PowerShell) and run:

```bash
npm install -g pnpm
```

3. **Foundry** (the Solidity toolkit). On macOS/Linux:

```bash
curl -L https://foundry.paradigm.xyz | bash
```

then open a new terminal and run `foundryup`. On Windows, download the latest
`foundry_..._win32_amd64.zip` from https://github.com/foundry-rs/foundry/releases, unzip it to
`C:\Users\<you>\.foundry\bin` and add that folder to your PATH. (On this machine it is already
installed there.)

**Success:** `node -v`, `pnpm -v` and `forge --version` all print versions.

## Step 2 — Install the project and create test wallets

In the `Bounded` folder:

```bash
pnpm install
```

```bash
pnpm setup:wallets
```

This creates a file called `.env` holding **four new test-only wallets**: operator, agent, option
writer and demo customer. It prints only their public addresses (these are safe to share).

**Success:** you see four lines like `Operator (governance)  0xAbC…`.

> Protect `.env`: it contains private keys. It is excluded from git. Never email it, upload it or
> paste it anywhere. These wallets are for testnet only: never send real money to them.

## Step 3 — Get free test ETH for the operator wallet

The operator pays for deploying the contracts and gives a little gas to the agent and writer.
You need only about **0.002 Base Sepolia ETH** (at current gas prices, deploying costs ~0.0003 ETH and each demo run ~0.00005 ETH). One claim from any faucet is enough.

1. Copy the **Operator** address printed in step 2.
2. Open the Coinbase Developer Platform faucet: https://portal.cdp.coinbase.com/products/faucet
   (sign in with a free Coinbase Developer account).
3. Choose network **Base Sepolia**, token **ETH**, paste the operator address, and click the claim button.
   Repeat a few times if one claim is not enough.
4. If the CDP faucet won't let you in (for example, the phone code never arrives), use any faucet from
   Base's official list (https://docs.base.org/chain/network-faucets). Choose **Base Sepolia** and paste
   the operator address:
   - Alchemy: https://www.alchemy.com/faucets/base-sepolia (free Alchemy account, email sign-up)
   - thirdweb: https://thirdweb.com/base-sepolia-testnet
   - QuickNode: https://faucet.quicknode.com/base/sepolia
   - ethfaucet.com: https://ethfaucet.com/networks/base
   - Superchain faucet: https://console.optimism.io/faucet
   Some faucets refuse wallets that hold no mainnet ETH or ask you to sign in; if one refuses, try the next.

### Option B — no mainnet money at all: Ethereum Sepolia faucet + bridge

Most Base Sepolia faucets now require a small real (mainnet) ETH balance to stop bots. If you have
none, get **Ethereum Sepolia** ETH instead and bridge it:

1. Open the proof-of-work faucet https://sepolia-faucet.pk910.de. Paste the **operator** address and
   click **Start Mining**. Your browser does some computing for you instead of asking for money.
   Leave the tab open for 10-30 minutes, then click **Stop Mining and claim rewards**. Aim for at least
   0.01 Sepolia ETH (bridging itself costs a little Ethereum Sepolia gas).
   Alternative: Google's faucet https://cloud.google.com/application/web3/faucet/ethereum/sepolia
   (Google sign-in, choose Ethereum Sepolia).
2. Check it arrived: https://sepolia.etherscan.io/address/<operator address>
3. Run:

```bash
pnpm bridge:sepolia
```

   This sends the ETH through Base's official bridge
   (`0xfd0Bf71F60660E2f608ed56e1659C450eB113120` on Ethereum Sepolia) to the **same address on Base
   Sepolia**, and waits until it arrives (usually 1-5 minutes).

**Success:** the script prints "Arrived" with your Base Sepolia balance.

**Success:** open `https://sepolia.basescan.org/address/<operator address>`: the balance is above 0.
Or run:

```bash
pnpm check:env
```

Then get **test USDC** (Bounded settles in Circle's test USDC): open https://faucet.circle.com, choose
**USDC** and **Base Sepolia**, and claim 20 USDC for each of the operator, writer and customer addresses
(one captcha each, no sign-in). The deploy step seeds the treasury and lending pool from it.

## Step 4 — Run the tests (optional but recommended)

```bash
pnpm test
```

**Success:** `103 tests passed` for the contracts and `23 passed` for TypeScript.

## Step 5 — Deploy the contracts to Base Sepolia

```bash
pnpm deploy:sepolia
```

This deploys 10 contracts, wires them together, gives gas to the agent and writer, and writes the
addresses to `deployments/84532.json`. It takes 1–3 minutes.

**Success:** it prints a BaseScan link for each contract and "Done". Open one link: you will see the
contract and its creation transaction.

## Step 6 — Builder Code (optional)

A Builder Code tags Bounded's transactions as coming from this app (ERC-8021 attribution).

1. Go to https://base.dev and sign in.
2. Open **Settings** → your project → **Builder Code**, and copy the code (it looks like `bc_xxxxxxxx`).
3. Open `.env` in a text editor and set `BUILDER_CODE=bc_xxxxxxxx`. Save.

**Success:** the Setup page shows step 5 green; transactions' input data on BaseScan ends with the
repeating `8021` marker.

## Step 7 — Live research (optional)

Without a key, research runs in a clearly labelled **fixture mode** (no news, no prices).
For live, cited research, use **one** of:

- **Gemini:** create a key at https://aistudio.google.com/apikey and put it in `.env` as `GEMINI_API_KEY=...`.
  Free keys usually have no Google Search grounding quota; Bounded then cites news it retrieves itself
  from public feeds, and the report says so.
- **Claude:** create a key at https://console.anthropic.com and put it in `.env` as `ANTHROPIC_API_KEY=...`.

Keys go in **`.env`**, never in `.env.example` (that file is published with the code). Never paste keys into chat.

## Step 8 — Start the app

```bash
pnpm dev
```

Open http://localhost:3000/setup — every row should be green (5 and 6 are optional).
Then open **Run cycle** and follow the ten steps.

## Step 9 — Connect your own wallet (optional)

The demo works without a browser wallet (it uses the server-side test wallets). To pay for a report
yourself:

1. Install the Coinbase Wallet or MetaMask browser extension and **create a new wallet** for testing.
2. In Bounded, click **Connect wallet** → choose your wallet → approve.
3. If asked, click **Switch to Base Sepolia**.
4. Get a little test ETH for that wallet (step 3), then in the wallet menu click **Get 100 test dollars**.
5. On **Research**, click **Pay with my wallet** and sign the request. Signing costs no gas.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Could not reach the Tokenized Stocks API" | Some networks block `api.coinbase.com` at DNS. Set your computer's DNS to 1.1.1.1 or 8.8.8.8, or use another network. Everything else still works. |
| "Operator needs at least 0.0015 test ETH" | Repeat step 3, or try another faucet from the list. |
| Agent actions fail with "insufficient funds for gas" | Run `pnpm fund:agent`. |
| RPC errors or timeouts | Get a Base Sepolia Node URL at https://portal.cdp.coinbase.com (Node) and put it in `BASE_SEPOLIA_RPC_URL`. |
| x402 payment fails | The exact facilitator error is shown. Check the customer has tUSD (`pnpm demo:reset` tops it up) and that the app is reachable at `APP_URL`. |
| Demo got into a strange state | Click **Reset** (or `pnpm demo:reset`). |
