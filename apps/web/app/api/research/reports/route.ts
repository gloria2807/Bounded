import { listReports } from "@bounded/agent";
import { json } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Reports that were paid for (or produced internally by the agent). Unpaid reports are never listed. */
export async function GET() {
  return json({ reports: listReports().filter((r) => r.status !== "awaiting-settlement") });
}
