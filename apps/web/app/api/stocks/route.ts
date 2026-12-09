import { officialUniverse } from "@bounded/agent";
import { API_CAPABILITIES, TOKENIZED_STOCKS_API, ELIGIBILITY_DISCLAIMER, NAV_DISCLAIMER } from "@bounded/shared";
import { json } from "@/lib/server";

export const dynamic = "force-dynamic";

/** The official Coinbase-issued tokenized stock universe, all pages, straight from the Base API. */
export async function GET(req: Request) {
  const force = new URL(req.url).searchParams.get("refresh") === "1";
  const u = await officialUniverse(force);
  return json({
    source: TOKENIZED_STOCKS_API,
    fetchedAt: u.data?.fetchedAt ?? null,
    pages: u.data?.pages ?? 0,
    skipped: u.data?.skipped ?? 0,
    assets: u.data?.assets ?? [],
    error: u.error,
    capabilities: API_CAPABILITIES,
    disclaimers: { eligibility: ELIGIBILITY_DISCLAIMER, nav: NAV_DISCLAIMER },
  });
}
