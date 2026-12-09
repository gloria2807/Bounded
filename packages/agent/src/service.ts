import { randomUUID } from "node:crypto";
import { TokenizedStockService, type StockAsset } from "@bounded/shared";
import { getEnv } from "./env";
import { addEntry, saveJson, loadJson, listJson, readJournal, type JournalEntry } from "./journal";
import { researchProvider, evaluateConstraints, type ResearchReport, type ResearchContext } from "./research";
import { state } from "./actions";

// ------------------------------------------------------------------ official stock universe (cached)
let universe: { at: number; data: Awaited<ReturnType<TokenizedStockService["listAllStocks"]>> | null; error: string | null } | null = null;

export function stockService(): TokenizedStockService {
  return new TokenizedStockService({ navMaxAgeSeconds: getEnv().NAV_MAX_AGE_SECONDS });
}

/** Fetch the official universe (all pages). Cached 5 minutes; errors are returned, never masked. */
export async function officialUniverse(force = false) {
  if (!force && universe && Date.now() - universe.at < 5 * 60_000) return universe;
  try {
    const data = await stockService().listAllStocks();
    universe = { at: Date.now(), data, error: null };
  } catch (e) {
    universe = { at: Date.now(), data: null, error: e instanceof Error ? e.message : String(e) };
  }
  return universe;
}

export async function officialNvda(): Promise<{ asset: StockAsset | null; error: string | null }> {
  const u = await officialUniverse();
  if (!u.data) return { asset: null, error: u.error };
  // Coinbase tokenized stock symbols carry a trailing lowercase "c" (e.g. "NVDAc").
  const asset = u.data.assets.find((a) => /^NVDAc?$/.test(a.symbol ?? "")) ?? null;
  return { asset, error: asset ? null : "NVDA is not listed in the official Tokenized Stocks API response." };
}

// ------------------------------------------------------------------ research
export interface PaymentInfo {
  settlementTx: string | null;
  payer: string | null;
  amount: string;
  asset: string;
  network: string;
  payTo: string;
}

/**
 * Live research is slow (web retrieval + model). The research part of a live report made in the last
 * RESEARCH_CACHE_MINUTES is reused (stored in .data so every API route shares it): its original
 * generatedAt is kept so readers see when it was researched. The budget checks and recommendation
 * are ALWAYS recomputed from current onchain state. Fixture reports are not cached.
 */
export async function produceReport(symbol = "NVDA-DEMO"): Promise<ResearchReport> {
  const ctx = await researchContext();
  const ttl = Number(process.env.RESEARCH_CACHE_MINUTES ?? 30) * 60_000;
  const cached = loadJson<{ at: number; report: ResearchReport }>("cache", "research");
  if (cached && Date.now() - cached.at < ttl && cached.report.symbol === symbol && cached.report.mode === "live") {
    return withFreshRecommendation({ ...cached.report, id: randomUUID() }, ctx);
  }
  const report = await researchProvider().research(symbol, ctx);
  if (report.mode === "live") saveJson("cache", "research", { at: Date.now(), report });
  return report;
}

async function researchContext(): Promise<ResearchContext> {
  const s = await state();
  const { asset, error } = await officialNvda();
  return {
    treasuryUsd: s.balances.treasuryUsd,
    marketPrice: s.stock.marketPrice,
    maxStockPurchase: s.policy.limits.maxStockPurchase,
    borrowingPaused: s.policy.borrowingPaused,
    officialListing: asset,
    officialListingError: error,
  };
}

function withFreshRecommendation(r: ResearchReport, ctx: ResearchContext): ResearchReport {
  const { qty, cost, constraints, failed } = evaluateConstraints(ctx);
  const action = failed.length ? "reject" : "buy-and-protect";
  return {
    ...r,
    recommendation: {
      action,
      stockQuantity: qty.toString(),
      estimatedCost: cost.toString(),
      rationale:
        action === r.recommendation.action
          ? r.recommendation.rationale
          : action === "reject"
            ? "Constraints are not met at current balances, so the agent will not buy."
            : "Constraints are met at current balances: buy the position and protect it with the fully collateralised put before borrowing.",
      constraints,
      rejectedReason: failed.length ? failed.map((f) => `${f.check}: ${f.detail}`).join("; ") : null,
    },
  };
}

export interface StoredReport {
  report: ResearchReport;
  payment: PaymentInfo | null;
  status: "awaiting-settlement" | "paid" | "unpaid-internal";
}

export function storeReport(r: StoredReport): void {
  saveJson("reports", r.report.id, r);
}

export function getReport(id: string): StoredReport | null {
  return loadJson<StoredReport>("reports", id);
}

export function listReports(): StoredReport[] {
  return listJson<StoredReport>("reports").sort((a, b) => b.report.generatedAt.localeCompare(a.report.generatedAt));
}

export function journalResearch(r: ResearchReport, payment: PaymentInfo | null): JournalEntry {
  return addEntry({
    kind: "research",
    status: "info",
    title: `${r.mode === "fixture" ? "FIXTURE " : ""}research report on ${r.symbol}`,
    research: `${r.facts.length} sourced facts, ${r.sources.length} sources, ${r.risks.length} risks, confidence ${r.confidence}. ${r.mode === "fixture" ? "Deterministic fixture, not live research." : `Live research by ${r.model}.`}`,
    decision: `Recommendation: ${r.recommendation.action}. ${r.recommendation.rationale}`,
    blockchain: payment?.settlementTx ? `Paid via x402: settlement ${payment.settlementTx}.` : "No payment for internal research.",
    data: { reportId: r.id },
  });
}

// ------------------------------------------------------------------ cycle progress
export const DEMO_STEPS = [
  { n: 1, key: "earn", title: "Earn", kinds: ["x402-payment"] },
  { n: 2, key: "allocate", title: "Allocate", kinds: ["allocation"] },
  { n: 3, key: "research", title: "Research", kinds: ["research"] },
  { n: 4, key: "invest", title: "Invest revenue", kinds: ["revenue-investment"] },
  { n: 5, key: "treasury", title: "Buy", kinds: ["stock-purchase"] },
  { n: 6, key: "protect", title: "Protect", kinds: ["put-purchase"] },
  { n: 7, key: "borrow", title: "Borrow", kinds: ["borrow"] },
  { n: 8, key: "spend", title: "Spend", kinds: ["working-capital"] },
  { n: 9, key: "repay", title: "Earn & repay", kinds: ["x402-payment", "allocation"] },
  { n: 10, key: "stress", title: "Shock", kinds: ["stress-event"] },
  { n: 11, key: "response", title: "Respond", kinds: ["pause"] },
  { n: 12, key: "recover", title: "Recover", kinds: ["exercise"] },
  { n: 13, key: "result", title: "Result", kinds: [] },
] as const;

/** Entries since the most recent confirmed reset: the current demo run. */
export function currentRun(): JournalEntry[] {
  const all = readJournal();
  let i = all.length - 1;
  for (; i >= 0; i--) if (all[i]?.kind === "reset" && all[i]?.status === "confirmed") break;
  return all.slice(i + 1);
}

export function demoProgress() {
  const run = currentRun();
  const ok = (e: JournalEntry) => e.status === "confirmed" || e.status === "info";
  const borrowAt = run.findIndex((e) => e.kind === "borrow" && e.status === "confirmed");
  const before = borrowAt < 0 ? run : run.slice(0, borrowAt);
  const after = borrowAt < 0 ? [] : run.slice(borrowAt + 1);
  const repaid = (e: JournalEntry) => {
    const split = (e.data as { split?: { repayment?: string } } | undefined)?.split;
    return e.kind === "allocation" && ok(e) && BigInt(split?.repayment ?? "0") > 0n;
  };
  const steps = DEMO_STEPS.map((s) => {
    const kinds = s.kinds as readonly string[];
    const pool = s.key === "earn" || s.key === "allocate" ? before : s.key === "repay" ? after : run;
    const entries = pool.filter((e) => kinds.includes(e.kind) || (s.key === "borrow" && e.kind === "rejected"));
    const complete = !kinds.length ? false : s.key === "repay" ? after.some(repaid) : entries.some((e) => kinds.includes(e.kind) && ok(e));
    return { ...s, complete, entries };
  });
  const firstOpen = steps.find((s) => !s.complete && s.kinds.length);
  const lastStep = steps[steps.length - 1];
  if (lastStep) lastStep.complete = !firstOpen;
  return { steps, current: firstOpen?.n ?? DEMO_STEPS.length, run };
}
