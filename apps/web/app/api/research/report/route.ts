import { NextResponse, type NextRequest } from "next/server";
import { withX402 } from "@x402/next";
import { loadDeployment, produceReport, storeReport } from "@bounded/agent";
import { X402_NETWORK } from "@bounded/shared";
import { resourceServer, reportPrice } from "@/lib/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The paid product: a stock research report for $0.05 via x402.
 *  1. No PAYMENT-SIGNATURE header -> withX402 answers HTTP 402 with the payment requirements.
 *  2. With a signed payment -> the facilitator VERIFIES it, then this handler builds the report.
 *  3. withX402 SETTLES through the facilitator and only then releases the response body.
 *     If settlement fails the customer receives the failure, never the report.
 * payTo is the RevenueSplitter contract, so the money lands directly in Bounded's revenue system.
 */
async function handler(req: NextRequest): Promise<NextResponse> {
  const symbol = new URL(req.url).searchParams.get("symbol") ?? "NVDA-DEMO";
  try {
    const report = await produceReport(symbol);
    storeReport({ report, payment: null, status: "awaiting-settlement" });
    const res = NextResponse.json({ report });
    res.headers.set("x-bounded-report-id", report.id);
    return res;
  } catch (e) {
    // status >= 400: withX402 cancels settlement, so the customer is not charged for a failed report.
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}

let wrapped: { key: string; fn: (req: NextRequest) => Promise<NextResponse> } | null = null;

function paidHandler() {
  const d = loadDeployment();
  const price = reportPrice();
  if (!d || !price) return null;
  const key = `${d.contracts.RevenueSplitter}:${d.contracts.USD}`;
  if (wrapped?.key === key) return wrapped.fn;
  const fn = withX402(
    handler,
    {
      accepts: [{ scheme: "exact", price: price.price, network: X402_NETWORK, payTo: d.contracts.RevenueSplitter }],
      description: "Bounded stock research report (NVDA-DEMO)",
      mimeType: "application/json",
    },
    resourceServer(),
  ) as (req: NextRequest) => Promise<NextResponse>;
  wrapped = { key, fn };
  return fn;
}

export async function GET(req: NextRequest) {
  const fn = paidHandler();
  if (!fn) {
    return NextResponse.json({ error: "Contracts are not deployed, so there is no RevenueSplitter to receive payment yet." }, { status: 503 });
  }
  return fn(req);
}
