import { assess, state, loadDeployment } from "@bounded/agent";
import { json, errorJson } from "@/lib/server";

export const dynamic = "force-dynamic";

/** The agent's deterministic risk assessment at a (simulated) price. Read-only, no transactions. */
export async function GET(req: Request) {
  if (!loadDeployment()) return errorJson(new Error("Contracts not deployed"), 503);
  const p = new URL(req.url).searchParams.get("price");
  try {
    return json(assess(await state(), p ? BigInt(p) : null));
  } catch (e) {
    return errorJson(e);
  }
}
