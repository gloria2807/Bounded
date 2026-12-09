import "server-only";
import { NextResponse } from "next/server";
import { x402ResourceServer } from "@x402/next";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import {
  getEnv,
  loadDeployment,
  serialize,
  addEntry,
  getReport,
  storeReport,
  journalResearch,
  type PaymentInfo,
} from "@bounded/agent";
import { X402_NETWORK, CIRCLE_USDC_BASE_SEPOLIA } from "@bounded/shared";

export function json(data: unknown, status = 200) {
  return NextResponse.json(serialize(data), { status });
}

export function errorJson(e: unknown, status = 500) {
  const message = e instanceof Error ? e.message : String(e);
  return NextResponse.json({ error: message, name: e instanceof Error ? e.name : "Error" }, { status });
}

/** $0.05 in 6-decimal base units. */
export const REPORT_PRICE_UNITS = "50000";

/**
 * The x402 price for a report. With Circle USDC this is the documented "$0.05" money string.
 * With Bounded Test USD (tUSD) it is an explicit AssetAmount naming the token and its EIP-712
 * domain, so the "exact" EVM scheme can produce a valid EIP-3009 authorization for it.
 */
export function reportPrice() {
  const d = loadDeployment();
  if (!d) return null;
  if (d.usdMode === "external" && d.contracts.USD.toLowerCase() === CIRCLE_USDC_BASE_SEPOLIA.toLowerCase()) {
    return { price: "$0.05" as const, asset: d.contracts.USD, label: "USDC (Circle, Base Sepolia)" };
  }
  return {
    price: { asset: d.contracts.USD, amount: REPORT_PRICE_UNITS, extra: { name: "Bounded Test USD", version: "2" } },
    asset: d.contracts.USD,
    label: "tUSD (Bounded Test USD, Base Sepolia)",
  };
}

let server: x402ResourceServer | null = null;

export function resourceServer(): x402ResourceServer {
  if (server) return server;
  const env = getEnv();
  const facilitator = new HTTPFacilitatorClient({ url: env.X402_FACILITATOR_URL });
  server = new x402ResourceServer(facilitator).register(X402_NETWORK, new ExactEvmScheme());
  server.onAfterSettle(async (ctx) => {
    const reportId = findReportId(ctx.transportContext);
    const payment: PaymentInfo = {
      settlementTx: ctx.result.success ? ctx.result.transaction : null,
      payer: ctx.result.payer ?? null,
      amount: String(ctx.requirements.amount),
      asset: String(ctx.requirements.asset),
      network: String(ctx.requirements.network),
      payTo: String(ctx.requirements.payTo),
    };
    if (reportId) {
      const stored = getReport(reportId);
      if (stored) {
        storeReport({ ...stored, payment, status: ctx.result.success ? "paid" : "awaiting-settlement" });
        if (ctx.result.success) journalResearch(stored.report, payment);
      }
    }
    addEntry({
      kind: "x402-payment",
      status: ctx.result.success ? "confirmed" : "failed",
      title: `x402 research payment ${ctx.result.success ? "settled" : "failed"}`,
      research: `Customer ${payment.payer ?? "unknown"} requested a research report (HTTP 402 -> signed payment -> facilitator).`,
      decision: `Deliver report ${reportId ?? "(unknown)"} only after settlement.`,
      blockchain: ctx.result.success
        ? `Facilitator settled ${payment.amount} base units of ${payment.asset} to RevenueSplitter ${payment.payTo} on ${payment.network}. Transaction ${payment.settlementTx}.`
        : `Settlement failed: ${ctx.result.errorReason ?? ctx.result.errorMessage ?? "unknown error"}`,
      txs: payment.settlementTx
        ? [{ hash: payment.settlementTx as `0x${string}`, from: payment.payer ?? "", to: payment.asset, function: "transferWithAuthorization (via facilitator)", status: "success", builderCodeAttached: false }]
        : [],
      data: { reportId, payment },
    });
  });
  return server;
}

function findReportId(transport: unknown): string | null {
  const t = transport as { responseHeaders?: Record<string, string>; responseBody?: Buffer | Uint8Array } | undefined;
  const h = t?.responseHeaders?.["x-bounded-report-id"];
  if (h) return h;
  try {
    if (t?.responseBody) return (JSON.parse(Buffer.from(t.responseBody).toString("utf8")) as { report?: { id?: string } }).report?.id ?? null;
  } catch {
    /* ignore */
  }
  return null;
}
