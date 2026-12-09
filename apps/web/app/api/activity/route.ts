import { readChainEvents, readJournal, loadDeployment } from "@bounded/agent";
import { json } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const journal = readJournal().slice().reverse();
  if (!loadDeployment()) return json({ events: [], journal, eventsError: "Contracts not deployed yet." });
  try {
    const events = await readChainEvents();
    return json({ events, journal, eventsError: null });
  } catch (e) {
    return json({ events: [], journal, eventsError: e instanceof Error ? e.message : String(e) });
  }
}
