/** Reset the testnet demo to the Friday starting point (governance key). Same as the UI button. */
import { resetDemo } from "@bounded/agent";

const e = await resetDemo();
console.log(`Reset: ${e.status}`);
console.log(e.blockchain ?? e.error ?? "");
for (const t of e.txs) console.log(`  ${t.status.padEnd(8)} ${t.function.padEnd(26)} https://sepolia.basescan.org/tx/${t.hash}`);
if (e.status !== "confirmed") process.exit(1);
