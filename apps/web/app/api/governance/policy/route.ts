import { z } from "zod";
import { setRevenuePolicy, getEnv } from "@bounded/agent";
import { json, errorJson } from "@/lib/server";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const Body = z.object({
  reserveBps: z.coerce.number().int().min(1_000).max(5_000),
  repaymentBps: z.coerce.number().int().min(0).max(7_000),
  investBps: z.coerce.number().int().min(0).max(10_000),
});

/**
 * Governance (the user, via the operator key) sets the revenue policy. The contracts enforce the
 * same bounds; the agent key cannot call this. Disabled with ENABLE_DEMO_ADMIN=false.
 */
export async function POST(req: Request) {
  if (getEnv().ENABLE_DEMO_ADMIN !== "true") return errorJson(new Error("Governance actions are disabled."), 403);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return errorJson(new Error(parsed.error.issues[0]?.message ?? "Invalid policy"), 400);
  const p = parsed.data;
  if (p.reserveBps + p.repaymentBps > 10_000) return errorJson(new Error("Reserve + repayment cannot exceed 100%."), 400);
  try {
    return json({
      entry: await setRevenuePolicy({ reserveBps: BigInt(p.reserveBps), repaymentBps: BigInt(p.repaymentBps), investBps: BigInt(p.investBps) }),
    });
  } catch (e) {
    return errorJson(e);
  }
}
