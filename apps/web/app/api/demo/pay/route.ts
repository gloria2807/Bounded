import { wrapFetchWithPayment, x402Client, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";
import { getEnv, hasKey, loadDeployment } from "@bounded/agent";
import { X402_NETWORK } from "@bounded/shared";
import { json, errorJson } from "@/lib/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Demo customer: a SEPARATE test wallet (CUSTOMER_PRIVATE_KEY) buys a report from this app's own
 * x402 endpoint over real HTTP. It receives the genuine 402, signs an EIP-3009 authorization, and
 * the public facilitator settles it on Base Sepolia. Nothing here bypasses the paywall.
 */
export async function POST(req: Request) {
  if (!hasKey("customer")) return errorJson(new Error("CUSTOMER_PRIVATE_KEY is not set. Run pnpm setup:wallets."), 400);
  const origin = new URL(req.url).origin || getEnv().APP_URL;
  const url = `${origin}/api/research/report?symbol=NVDA-DEMO`;
  const steps: { step: string; at: string; detail: string }[] = [];
  const log = (step: string, detail: string) => steps.push({ step, at: new Date().toISOString(), detail });
  try {
    const probe = await fetch(url);
    log("request", `GET ${url} without payment -> HTTP ${probe.status}`);
    if (probe.status !== 402) {
      const text = await probe.text();
      return json({ ok: false, steps, error: `Expected HTTP 402, got ${probe.status}: ${text.slice(0, 300)}` }, 502);
    }
    const required = probe.headers.get("payment-required");
    log("402", required ? "Server returned PAYMENT-REQUIRED requirements" : "402 returned (requirements in body)");

    const client = new x402Client().register(X402_NETWORK, new ExactEvmScheme(privateKeyToAccount(getEnv().CUSTOMER_PRIVATE_KEY as `0x${string}`)));
    const usdAsset = loadDeployment()?.contracts.USD;
    // Spend controls: the customer only pays in this deployment's dollar token, max $0.10 per payment.
    if (usdAsset) client.setSpendControls({ allowedAssets: [{ network: X402_NETWORK, asset: usdAsset, maxAmountPerPayment: "100000" }] });
    const paidFetch = wrapFetchWithPayment(fetch, client);
    log("sign", "Customer wallet signs an EIP-3009 transferWithAuthorization for $0.05 to RevenueSplitter");
    const res = await paidFetch(url);
    const header = res.headers.get("PAYMENT-RESPONSE") ?? res.headers.get("payment-response");
    const settlement = header ? decodePaymentResponseHeader(header) : null;
    const body = (await res.json().catch(() => null)) as { report?: { id: string }; error?: string } | null;
    if (!res.ok || !settlement?.success) {
      log("failed", `HTTP ${res.status}${settlement?.errorReason ? `: ${settlement.errorReason}` : ""}`);
      return json({ ok: false, steps, status: res.status, settlement, error: body?.error ?? settlement?.errorReason ?? `Payment failed with HTTP ${res.status}` }, 502);
    }
    log("settled", `Facilitator settled transaction ${settlement.transaction}`);
    log("delivered", `Report ${body?.report?.id} returned after settlement`);
    return json({ ok: true, steps, settlement, report: body?.report ?? null });
  } catch (e) {
    log("error", e instanceof Error ? e.message : String(e));
    return json({ ok: false, steps, error: e instanceof Error ? e.message : String(e) }, 502);
  }
}
