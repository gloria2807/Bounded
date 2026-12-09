import type { Hex } from "viem";
import {
  allocateRevenue,
  buyStock,
  protect,
  borrow,
  attemptOverLimitBorrow,
  recordStressEvent,
  pauseBorrowing,
  exercisePut,
  repay,
  attemptReserveInvestment,
  produceReport,
  storeReport,
  journalResearch,
  investRevenue,
  spendWorkingCapital,
} from "@bounded/agent";
import { SCENARIO, parseUnits } from "@bounded/shared";
import { json, errorJson } from "@/lib/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Agent actions. Each one reads chain state, simulates, submits with the AGENT's restricted key,
 * waits for the receipt and re-reads state. The agent key's authority is bounded by
 * AgentPolicyRegistry and the contracts; this route grants nothing extra.
 */
export async function POST(req: Request, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as Record<string, string | undefined>;
  const price = body.price ? BigInt(body.price) : SCENARIO.saturdayPrice;
  try {
    switch (action) {
      case "allocate":
        return json({ entry: await allocateRevenue(body.settlementTx as Hex | undefined) });
      case "research": {
        const report = await produceReport(body.symbol ?? "NVDA-DEMO");
        storeReport({ report, payment: null, status: "unpaid-internal" });
        return json({ entry: journalResearch(report, null), report });
      }
      case "invest":
        return json({ entry: await investRevenue() });
      case "spend":
        return json({ entry: await spendWorkingCapital(body.amount ? parseUnits(body.amount, 6) : undefined) });
      case "buy-stock":
        return json({ entry: await buyStock(body.reportId) });
      case "protect":
        return json({ entry: await protect() });
      case "borrow":
        return json({ entry: await borrow(body.amount ? parseUnits(body.amount, 6) : SCENARIO.borrow) });
      case "over-limit":
        return json({ entry: await attemptOverLimitBorrow(body.amount ? parseUnits(body.amount, 6) : SCENARIO.overLimitRequest) });
      case "stress":
        return json({ entry: await recordStressEvent(price) });
      case "pause":
        return json({ entry: await pauseBorrowing(`Simulated weekend decline to ${price.toString()} (6dp USD)`, price) });
      case "exercise":
        return json({ entry: await exercisePut(price) });
      case "repay":
        if (!body.amount) return errorJson(new Error("amount is required"), 400);
        return json({ entry: await repay(parseUnits(body.amount, 6)) });
      case "reserve-test":
        return json({ entry: await attemptReserveInvestment() });
      default:
        return errorJson(new Error(`Unknown action "${action}"`), 404);
    }
  } catch (e) {
    return errorJson(e);
  }
}
