/**
 * Deploy the full Bounded system to Base Sepolia with Foundry, then fund the agent and writer
 * with a little gas and export ABIs. Reproducible: run it again to deploy a fresh set.
 *
 *   pnpm deploy:sepolia                 deploy with Bounded Test USD (tUSD)
 *   USD_TOKEN_ADDRESS=0x... pnpm deploy:sepolia   use an existing 6-decimal token instead
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { formatEther, parseEther } from "viem";
import { getEnv, accountFor, publicClient, signer, loadDeployment, deploymentPath, resetDemo } from "@bounded/agent";
import { CIRCLE_USDC_BASE_SEPOLIA } from "@bounded/shared";

const env = getEnv();
const op = accountFor("operator").address;
const agent = accountFor("agent").address;
const writer = accountFor("writer").address;
const customer = accountFor("customer").address;

const chainId = await publicClient().getChainId();
if (chainId !== 84532) throw new Error(`RPC is chain ${chainId}; Bounded deploys only to Base Sepolia (84532).`);
const bal = await publicClient().getBalance({ address: op });
console.log(`Operator ${op} has ${formatEther(bal)} ETH on Base Sepolia`);
if (bal < parseEther("0.0015")) {
  throw new Error("Operator needs at least 0.0015 test ETH (deploying costs ~0.0003 ETH at current gas). Use a Base Sepolia faucet (docs/SETUP.md step 3), then retry.");
}

const forgeBin = [join(homedir(), ".foundry", "bin", process.platform === "win32" ? "forge.exe" : "forge"), "forge"].find((p) => p === "forge" || existsSync(p))!;
const args = ["script", "script/Deploy.s.sol:Deploy", "--rpc-url", env.BASE_SEPOLIA_RPC_URL, "--broadcast", "--slow"];
if (process.env.BASESCAN_API_KEY) args.push("--verify", "--verifier", "etherscan", "--etherscan-api-key", process.env.BASESCAN_API_KEY, "--chain", "84532");
console.log(`\nRunning: forge ${args.filter((a) => a !== process.env.BASESCAN_API_KEY && a !== env.BASE_SEPOLIA_RPC_URL).join(" ")}\n`);
const r = spawnSync(forgeBin, args, {
  cwd: "contracts",
  stdio: "inherit",
  env: {
    ...process.env,
    DEPLOYER_PRIVATE_KEY: env.DEPLOYER_PRIVATE_KEY,
    AGENT_ADDRESS: agent,
    WRITER_ADDRESS: writer,
    CUSTOMER_ADDRESS: customer,
    // Default: Circle test USDC. Set USD_TOKEN_MODE=mock to deploy Bounded Test USD instead.
    USD_TOKEN_ADDRESS: process.env.USD_TOKEN_MODE === "mock" ? "" : process.env.USD_TOKEN_ADDRESS || CIRCLE_USDC_BASE_SEPOLIA,
  },
});
if (r.status !== 0) throw new Error("forge script failed (see output above).");

const d = loadDeployment();
if (!d) throw new Error(`Deployment manifest missing at ${deploymentPath()}`);
console.log("\nDeployed contracts:");
for (const [k, v] of Object.entries(d.contracts)) console.log(`  ${k.padEnd(22)} https://sepolia.basescan.org/address/${v}`);

for (const [label, to, amount] of [["agent", agent, "0.0006"], ["writer", writer, "0.0003"]] as const) {
  const b = await publicClient().getBalance({ address: to });
  if (b < parseEther(amount) / 2n) {
    const hash = await signer("operator").sendTransaction({ to, value: parseEther(amount) });
    await publicClient().waitForTransactionReceipt({ hash });
    console.log(`Sent ${amount} ETH gas to ${label}: https://sepolia.basescan.org/tx/${hash}`);
  }
}
spawnSync("pnpm", ["-s", "abi:export"], { stdio: "inherit", shell: true });
if (d.usdMode === "external") {
  console.log("\nSeeding treasury, pool, writer and customer from the operator's USDC (reset)…");
  const e = await resetDemo();
  console.log(`Seed: ${e.status}. ${e.blockchain ?? e.error ?? ""}`);
}
console.log("\nDone. Start the app with: pnpm dev   then open http://localhost:3000/setup");
