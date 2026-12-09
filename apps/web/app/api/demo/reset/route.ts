import { resetDemo, getEnv } from "@bounded/agent";
import { json, errorJson } from "@/lib/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Governance (operator key) resets the testnet environment. Disabled with ENABLE_DEMO_ADMIN=false. */
export async function POST() {
  if (getEnv().ENABLE_DEMO_ADMIN !== "true") return errorJson(new Error("Demo admin actions are disabled."), 403);
  try {
    return json({ entry: await resetDemo() });
  } catch (e) {
    return errorJson(e);
  }
}
