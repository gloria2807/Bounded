import { getReport } from "@bounded/agent";
import { json, errorJson } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const r = getReport(id);
  if (!r || r.status === "awaiting-settlement") return errorJson(new Error("Report not found or not paid for"), 404);
  return json(r);
}
