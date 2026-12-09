/** Prints what is configured, without ever printing a secret. */
import { formatEther } from "viem";
import { getEnv, hasKey, accountFor, publicClient, loadDeployment, researchProviderName, researchModelName, type Role } from "@bounded/agent";

const env = getEnv();
const ok = (b: boolean) => (b ? "OK " : "-- ");
console.log("Bounded environment check\n");
console.log(`${ok(true)}RPC: ${env.BASE_SEPOLIA_RPC_URL.replace(/(\/v\d+\/)[^/]+$/, "$1***")}`);
try {
  const id = await publicClient().getChainId();
  console.log(`${ok(id === 84532)}Chain id ${id} ${id === 84532 ? "(Base Sepolia)" : "(expected 84532!)"}`);
} catch (e) {
  console.log(`-- RPC unreachable: ${(e as Error).message.split("\n")[0]}`);
}
for (const role of ["operator", "agent", "writer", "customer"] as Role[]) {
  if (!hasKey(role)) {
    console.log(`-- ${role} key missing (run pnpm setup:wallets)`);
    continue;
  }
  const a = accountFor(role).address;
  let bal = "?";
  try {
    bal = formatEther(await publicClient().getBalance({ address: a }));
  } catch {
    /* ignore */
  }
  console.log(`${ok(true)}${role.padEnd(9)} ${a}  ${bal} ETH`);
}
const d = loadDeployment();
console.log(`${ok(Boolean(d))}Contracts ${d ? `deployed (block ${d.deployedAtBlock}, ${d.usdMode})` : "not deployed (run pnpm deploy:sepolia)"}`);
console.log(`${ok(Boolean(env.BUILDER_CODE))}Builder Code ${env.BUILDER_CODE ? env.BUILDER_CODE : "not set (optional)"}`);
console.log(`${ok(researchProviderName() !== "fixture")}Research ${researchProviderName() === "fixture" ? "fixture mode (optional key not set)" : `live (${researchProviderName()}, ${researchModelName()})`}`);
console.log(`${ok(true)}x402 facilitator ${env.X402_FACILITATOR_URL}`);
