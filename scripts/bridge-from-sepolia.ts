/**
 * Move the OPERATOR wallet's test ETH from Ethereum Sepolia to Base Sepolia through Base's official
 * L1StandardBridge (https://docs.base.org/base-chain/network-information/base-contracts).
 * Use this when Base Sepolia faucets require mainnet funds but an Ethereum Sepolia faucet works.
 *
 *   pnpm bridge:sepolia            bridge everything except a small gas reserve
 *   pnpm bridge:sepolia 0.01       bridge a specific amount (ETH)
 *
 * Test ETH only. The ETH arrives at the SAME address on Base Sepolia, usually within a few minutes.
 */
import { createPublicClient, createWalletClient, formatEther, http, parseEther, type Hex } from "viem";
import { sepolia, baseSepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { getEnv } from "@bounded/agent";

const L1_STANDARD_BRIDGE = "0xfd0Bf71F60660E2f608ed56e1659C450eB113120" as const; // Base Sepolia's bridge on Ethereum Sepolia
const BRIDGE_ABI = [
  {
    type: "function",
    name: "depositETH",
    stateMutability: "payable",
    inputs: [
      { name: "_minGasLimit", type: "uint32" },
      { name: "_extraData", type: "bytes" },
    ],
    outputs: [],
  },
] as const;

const env = getEnv();
if (!env.DEPLOYER_PRIVATE_KEY) throw new Error("DEPLOYER_PRIVATE_KEY missing. Run pnpm setup:wallets.");
const account = privateKeyToAccount(env.DEPLOYER_PRIVATE_KEY as Hex);
const l1Rpc = process.env.ETH_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const l1 = createPublicClient({ chain: sepolia, transport: http(l1Rpc, { retryCount: 3 }) });
const l2 = createPublicClient({ chain: baseSepolia, transport: http(env.BASE_SEPOLIA_RPC_URL, { retryCount: 3 }) });
const wallet = createWalletClient({ account, chain: sepolia, transport: http(l1Rpc, { retryCount: 3 }) });

const l1Bal = await l1.getBalance({ address: account.address });
const l2Before = await l2.getBalance({ address: account.address });
console.log(`Operator ${account.address}`);
console.log(`  Ethereum Sepolia: ${formatEther(l1Bal)} ETH`);
console.log(`  Base Sepolia:     ${formatEther(l2Before)} ETH`);
if (l1Bal === 0n) {
  console.log("\nNo Ethereum Sepolia ETH yet. Get some from a faucet first (docs/SETUP.md, step 3, option B).");
  process.exit(1);
}

// Keep enough for this transaction's gas on Ethereum Sepolia (generous: 150k gas at 2x current fees).
const fees = await l1.estimateFeesPerGas();
const gasReserve = 150_000n * (fees.maxFeePerGas ?? 0n) * 2n;
const requested = process.argv[2] ? parseEther(process.argv[2]) : l1Bal - gasReserve;
if (requested <= 0n || requested + gasReserve > l1Bal) {
  console.log(`\nNot enough to bridge after reserving ${formatEther(gasReserve)} ETH for Ethereum Sepolia gas.`);
  process.exit(1);
}

console.log(`\nBridging ${formatEther(requested)} ETH to Base Sepolia via ${L1_STANDARD_BRIDGE} …`);
const hash = await wallet.writeContract({
  address: L1_STANDARD_BRIDGE,
  abi: BRIDGE_ABI,
  functionName: "depositETH",
  args: [200_000, "0x"],
  value: requested,
});
console.log(`  Ethereum Sepolia tx: https://sepolia.etherscan.io/tx/${hash}`);
const rc = await l1.waitForTransactionReceipt({ hash, timeout: 300_000 });
if (rc.status !== "success") throw new Error("The bridge deposit reverted on Ethereum Sepolia. Nothing was moved.");
console.log(`  Confirmed in block ${rc.blockNumber}. Waiting for it to arrive on Base Sepolia (usually 1-5 minutes)…`);

const started = Date.now();
while (Date.now() - started < 20 * 60_000) {
  await new Promise((r) => setTimeout(r, 15_000));
  const now = await l2.getBalance({ address: account.address });
  if (now > l2Before) {
    console.log(`\nArrived. Base Sepolia balance: ${formatEther(now)} ETH`);
    console.log(`Check: https://sepolia.basescan.org/address/${account.address}`);
    console.log("Next: pnpm deploy:sepolia");
    process.exit(0);
  }
  process.stdout.write(".");
}
console.log("\nNot arrived after 20 minutes. Deposits can be slow when Ethereum Sepolia is busy; run pnpm check:env later.");
