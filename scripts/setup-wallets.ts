/**
 * Creates FOUR FRESH TEST-ONLY wallets and stores their private keys in .env (git-ignored).
 * Never prints private keys. Never overwrites a key that is already set.
 *
 *   operator  deploys contracts, governance, lender, resets the demo   (needs test ETH)
 *   agent     the restricted autonomous agent signer                    (gets ETH from operator)
 *   writer    the demo option writer / counterparty                     (gets ETH from operator)
 *   customer  pays for research via x402                                (needs test dollars only)
 */
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const ENV = ".env";
if (!existsSync(ENV)) {
  copyFileSync(".env.example", ENV);
  console.log("Created .env from .env.example");
}
let text = readFileSync(ENV, "utf8");
const keys = ["DEPLOYER_PRIVATE_KEY", "AGENT_PRIVATE_KEY", "WRITER_PRIVATE_KEY", "CUSTOMER_PRIVATE_KEY"] as const;
const labels: Record<(typeof keys)[number], string> = {
  DEPLOYER_PRIVATE_KEY: "Operator (governance)",
  AGENT_PRIVATE_KEY: "Agent",
  WRITER_PRIVATE_KEY: "Option writer",
  CUSTOMER_PRIVATE_KEY: "Demo customer",
};

for (const k of keys) {
  const m = text.match(new RegExp(`^${k}=(.*)$`, "m"));
  const current = m?.[1]?.trim() ?? "";
  if (/^0x[0-9a-fA-F]{64}$/.test(current)) {
    console.log(`${labels[k].padEnd(22)} ${privateKeyToAccount(current as `0x${string}`).address}  (kept existing key)`);
    continue;
  }
  const pk = generatePrivateKey();
  text = m ? text.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${pk}`) : `${text.trimEnd()}\n${k}=${pk}\n`;
  console.log(`${labels[k].padEnd(22)} ${privateKeyToAccount(pk).address}  (new)`);
}
writeFileSync(ENV, text);
console.log(`
Keys were written to .env (which git ignores). They are TEST-ONLY: never send real funds to them.
Next step: fund the OPERATOR address above with Base Sepolia test ETH (docs/SETUP.md, step 3).`);
