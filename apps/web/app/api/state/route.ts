import { getEnv, loadDeployment, hasKey, accountFor, demoProgress, state, builderDataSuffix, researchProviderName, researchModelName } from "@bounded/agent";
import { json, errorJson, reportPrice } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Everything the UI needs in one call. Onchain values are read live; nothing is cached or invented. */
export async function GET() {
  const env = getEnv();
  const deployment = loadDeployment();
  const roles = {
    agent: hasKey("agent") ? accountFor("agent").address : null,
    operator: hasKey("operator") ? accountFor("operator").address : null,
    writer: hasKey("writer") ? accountFor("writer").address : null,
    customer: hasKey("customer") ? accountFor("customer").address : null,
  };
  const config = {
    researchMode: researchProviderName() === "fixture" ? "fixture" : "live",
    researchProvider: researchProviderName(),
    model: researchModelName(),
    builderCode: env.BUILDER_CODE?.trim() || null,
    builderSuffix: builderDataSuffix() ?? null,
    facilitator: env.X402_FACILITATOR_URL,
    rpc: env.BASE_SEPOLIA_RPC_URL.replace(/(\/v\d+\/)[^/]+$/, "$1•••"),
    keys: roles,
    demoAdmin: env.ENABLE_DEMO_ADMIN === "true",
    price: reportPrice() ? { label: reportPrice()!.label, units: "50000" } : null,
  };
  if (!deployment) return json({ deployed: false, deployment: null, state: null, config, progress: demoProgress(), error: null });
  try {
    const s = await state();
    return json({ deployed: true, deployment, state: s, config, progress: demoProgress(), error: null });
  } catch (e) {
    return json({ deployed: true, deployment, state: null, config, progress: demoProgress(), error: e instanceof Error ? e.message : String(e) });
  }
}

export async function POST() {
  return errorJson(new Error("Method not allowed"), 405);
}
