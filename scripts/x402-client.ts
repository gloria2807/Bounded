/**
 * Standalone x402 test client. Buys one research report from a running Bounded server using the
 * demo customer wallet (CUSTOMER_PRIVATE_KEY). Shows the real 402, the settlement and the report.
 *
 *   pnpm dev            (in another terminal)
 *   pnpm x402:client    [optional URL, default http://localhost:3000]
 */
import { wrapFetchWithPayment, x402Client, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";
import { getEnv, loadDeployment } from "@bounded/agent";
import { X402_NETWORK, formatUsd } from "@bounded/shared";

const env = getEnv();
if (!env.CUSTOMER_PRIVATE_KEY) throw new Error("CUSTOMER_PRIVATE_KEY missing. Run pnpm setup:wallets.");
const base = process.argv[2] ?? env.APP_URL;
const url = `${base}/api/research/report?symbol=NVDA-DEMO`;
const account = privateKeyToAccount(env.CUSTOMER_PRIVATE_KEY as `0x${string}`);

console.log(`Customer ${account.address}\n1. GET ${url} (no payment)`);
const probe = await fetch(url);
console.log(`   -> HTTP ${probe.status}`);
const req = probe.headers.get("payment-required");
if (req) {
  const accepts = (JSON.parse(Buffer.from(req, "base64").toString("utf8")) as { accepts: { amount: string; asset: string; payTo: string; network: string }[] }).accepts[0];
  if (accepts) console.log(`   requirements: ${formatUsd(BigInt(accepts.amount))} of ${accepts.asset} to ${accepts.payTo} on ${accepts.network}`);
}
if (probe.status !== 402) {
  console.log(await probe.text());
  process.exit(1);
}

console.log("2. Signing EIP-3009 authorization and retrying with PAYMENT-SIGNATURE…");
const client = new x402Client().register(X402_NETWORK, new ExactEvmScheme(account));
const usdAsset = loadDeployment()?.contracts.USD;
// Spend controls: opt in to this deployment's dollar token only, capped at $0.10 per payment.
if (usdAsset) client.setSpendControls({ allowedAssets: [{ network: X402_NETWORK, asset: usdAsset, maxAmountPerPayment: "100000" }] });
const res = await wrapFetchWithPayment(fetch, client)(url);
const header = res.headers.get("PAYMENT-RESPONSE");
const settlement = header ? decodePaymentResponseHeader(header) : null;
console.log(`   -> HTTP ${res.status}`);
if (!res.ok || !settlement?.success) {
  console.log(`   Payment NOT settled: ${settlement?.errorReason ?? settlement?.errorMessage ?? (await res.text())}`);
  process.exit(1);
}
console.log(`3. Settled: https://sepolia.basescan.org/tx/${settlement.transaction}`);
const body = (await res.json()) as { report: { id: string; mode: string; summary: string; sources: unknown[]; recommendation: { action: string } } };
console.log(`4. Report ${body.report.id} (${body.report.mode}): ${body.report.sources.length} sources, recommendation ${body.report.recommendation.action}`);
console.log(`   ${body.report.summary.slice(0, 240)}…`);
console.log("\nThe payment is now in RevenueSplitter. Allocate it from the Demo page (step 2) or with the agent.");
