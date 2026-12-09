import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { formatUsd, formatStock, SCENARIO, type StockAsset } from "@bounded/shared";
import { getEnv } from "./env";

// ------------------------------------------------------------------ report schema
export const SourceSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  url: z.string().url(),
  retrievedAt: z.string(),
  pageAge: z.string().nullable(),
  stale: z.boolean().nullable(),
  origin: z.enum(["web-search", "news-feed", "official-api", "onchain", "documentation"]),
});

export const ResearchReportSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  subject: z.string(),
  generatedAt: z.string(),
  mode: z.enum(["live", "fixture"]),
  provider: z.string(),
  model: z.string().nullable(),
  summary: z.string(),
  facts: z.array(z.object({ statement: z.string(), sourceIds: z.array(z.number().int()) })),
  assumptions: z.array(z.string()),
  opinions: z.array(z.string()),
  risks: z.array(z.object({ risk: z.string(), severity: z.enum(["low", "medium", "high"]) })),
  missingInformation: z.array(z.string()),
  staleSources: z.array(z.number().int()),
  sources: z.array(SourceSchema),
  recommendation: z.object({
    action: z.enum(["buy-and-protect", "hold", "reject"]),
    stockQuantity: z.string(),
    estimatedCost: z.string(),
    rationale: z.string(),
    constraints: z.array(z.object({ check: z.string(), passed: z.boolean(), detail: z.string() })),
    rejectedReason: z.string().nullable(),
  }),
  confidence: z.enum(["low", "medium", "high"]),
  referenceListing: z
    .object({
      contractAddress: z.string(),
      symbol: z.string().nullable(),
      navPrice: z.number().nullable(),
      navUpdatedAt: z.string().nullable(),
      navStatus: z.enum(["fresh", "stale", "missing"]),
      multiplier: z.number().nullable(),
      note: z.string(),
    })
    .nullable(),
  disclaimer: z.string(),
});
export type ResearchReport = z.infer<typeof ResearchReportSchema>;
export type Source = z.infer<typeof SourceSchema>;

export const RESEARCH_DISCLAIMER =
  "Testnet build. Not investment advice. NVDA-DEMO is a mock token on Base Sepolia, not NVIDIA stock, not a Coinbase tokenized stock and not a security.";

// ------------------------------------------------------------------ context
export interface ResearchContext {
  treasuryUsd: bigint;
  marketPrice: bigint; // test execution price of NVDA-DEMO
  maxStockPurchase: bigint;
  borrowingPaused: boolean;
  officialListing: StockAsset | null; // official NVDA record from the Tokenized Stocks API, if fetched
  officialListingError: string | null;
}

/** Deterministic constraint checks. The LLM never decides whether the treasury can afford something. */
export function evaluateConstraints(ctx: ResearchContext) {
  const qty = SCENARIO.quantity;
  const cost = (qty * ctx.marketPrice) / 10n ** 18n;
  const constraints = [
    {
      check: "Treasury can pay for the purchase",
      passed: ctx.treasuryUsd >= cost,
      detail: `Cost ${formatUsd(cost)} vs treasury ${formatUsd(ctx.treasuryUsd)}`,
    },
    {
      check: "Within the agent's per-trade limit",
      passed: cost <= ctx.maxStockPurchase,
      detail: `Cost ${formatUsd(cost)} vs limit ${formatUsd(ctx.maxStockPurchase)}`,
    },
    {
      check: "Protection can be bought for the full position",
      passed: true,
      detail: `A ${formatUsd(SCENARIO.strike)} strike put on ${formatStock(qty)} tokens requires the writer to lock ${formatUsd((qty * SCENARIO.strike) / 10n ** 18n)}`,
    },
    {
      check: "Uses treasury funds only (never the operating reserve)",
      passed: true,
      detail: "Enforced by TreasuryVault and OperatingReserve contracts",
    },
  ];
  const failed = constraints.filter((c) => !c.passed);
  return { qty, cost, constraints, failed };
}

function officialListingSummary(ctx: ResearchContext): ResearchReport["referenceListing"] {
  const a = ctx.officialListing;
  if (!a) return null;
  return {
    contractAddress: a.contractAddress,
    symbol: a.symbol,
    navPrice: a.nav.price,
    navUpdatedAt: a.nav.updatedAt,
    navStatus: a.nav.status,
    multiplier: a.multiplier,
    note:
      "Official Coinbase-issued tokenized stock record from the Base Tokenized Stocks API (Base mainnet). Read-only reference. NAV is not an execution price and is never used for Bounded's credit decisions.",
  };
}

// ------------------------------------------------------------------ providers
export interface ResearchProvider {
  readonly name: string;
  readonly mode: "live" | "fixture";
  research(symbol: string, ctx: ResearchContext): Promise<ResearchReport>;
}

/**
 * FIXTURE provider: deterministic, clearly labelled, never presented as live research.
 * It contains no news (it cannot retrieve any) and cites only real, stable reference pages.
 */
export class FixtureResearchProvider implements ResearchProvider {
  readonly name = "fixture";
  readonly mode = "fixture" as const;

  async research(symbol: string, ctx: ResearchContext): Promise<ResearchReport> {
    const now = new Date().toISOString();
    const { qty, cost, constraints, failed } = evaluateConstraints(ctx);
    const sources: Source[] = [
      { id: 1, title: "Base docs: Tokenized Stocks API overview", url: "https://docs.base.org/sdks/tokenized-stocks/overview", retrievedAt: now, pageAge: null, stale: null, origin: "documentation" },
      { id: 2, title: "Base docs: List tokenized stocks (B20 multipliers, NAV, transfer policies)", url: "https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks", retrievedAt: now, pageAge: null, stale: null, origin: "documentation" },
      { id: 3, title: "NVIDIA investor relations", url: "https://investor.nvidia.com/", retrievedAt: now, pageAge: null, stale: null, origin: "documentation" },
      { id: 4, title: "NVIDIA filings on SEC EDGAR", url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001045810&type=10-K", retrievedAt: now, pageAge: null, stale: null, origin: "documentation" },
    ];
    const listing = officialListingSummary(ctx);
    const facts = [
      { statement: `${symbol} is a Bounded testnet mock token on Base Sepolia. It is not NVIDIA stock and not a Coinbase-issued tokenized stock.`, sourceIds: [] },
      { statement: `The Bounded test market currently quotes ${symbol} at ${formatUsd(ctx.marketPrice)} per token (a test execution price set by the operator, read onchain).`, sourceIds: [] },
      { statement: "The Base Tokenized Stocks API is read-only: it provides discovery, metadata, multipliers and NAV reference values, but no trading, execution or custody.", sourceIds: [1] },
      { statement: "B20 token multipliers can change with corporate actions, so one token should not be assumed to equal one share.", sourceIds: [2] },
      { statement: "The NAV reference value is not a live bid/ask or execution price and stops updating outside market hours.", sourceIds: [2] },
    ];
    if (listing) {
      facts.push({
        statement: `The official NVDA tokenized stock record lists contract ${listing.contractAddress}${listing.navPrice !== null ? ` with a NAV reference of ${listing.navPrice} (status: ${listing.navStatus})` : " with no NAV value"}.`,
        sourceIds: [1],
      });
    }
    const report: ResearchReport = {
      id: randomUUID(),
      symbol,
      subject: "NVIDIA Corporation (reference company for the NVDA-DEMO mock)",
      generatedAt: now,
      mode: "fixture",
      provider: this.name,
      model: null,
      summary:
        "FIXTURE REPORT (no live research was performed). This deterministic report explains the instrument and Bounded's constraints. It contains no news, prices or financial statements because fixture mode cannot retrieve any. Configure ANTHROPIC_API_KEY for live, cited research.",
      facts,
      assumptions: [
        "Assumes the agent wants a small, fully protected equity position funded by research revenue and seed capital.",
        `The protective put strike of ${formatUsd(SCENARIO.strike)} is fixed in this scenario.`,
      ],
      opinions: [
        "A position whose downside is covered by a fully funded put is a reasonable basis for conservative working-capital credit, as long as the loan ends before protection does.",
      ],
      risks: [
        { risk: "Put expiry: once the put expires the position is unprotected and credit capacity falls to zero.", severity: "high" },
        { risk: "Counterparty: protection is only as good as the writer's locked collateral (fully locked here, onchain).", severity: "medium" },
        { risk: "Premium cost reduces returns.", severity: "low" },
        { risk: "Smart-contract risk: these contracts are unaudited testnet code.", severity: "high" },
      ],
      missingInformation: [
        "Current company news (fixture mode cannot search the web).",
        "Live market price of NVIDIA shares (not available in fixture mode; the stress test uses simulated prices).",
        ...(ctx.officialListingError ? [`Official Tokenized Stocks API data: ${ctx.officialListingError}`] : []),
      ],
      staleSources: [],
      sources,
      recommendation: {
        action: failed.length ? "reject" : "buy-and-protect",
        stockQuantity: qty.toString(),
        estimatedCost: cost.toString(),
        rationale: failed.length
          ? "Constraints are not met, so the agent will not buy."
          : `Buy ${formatStock(qty)} ${symbol} for about ${formatUsd(cost)} from treasury funds, then buy a fully collateralised ${formatUsd(SCENARIO.strike)} put on the full quantity before borrowing.`,
        constraints,
        rejectedReason: failed.length ? failed.map((f) => `${f.check}: ${f.detail}`).join("; ") : null,
      },
      confidence: "low",
      referenceListing: listing,
      disclaimer: RESEARCH_DISCLAIMER,
    };
    return ResearchReportSchema.parse(report);
  }
}

/** What the model is asked to return in phase 2. It may only cite source ids we give it. */
const SynthesisSchema = z.object({
  summary: z.string(),
  facts: z.array(z.object({ statement: z.string(), sourceIds: z.array(z.number().int()) })),
  assumptions: z.array(z.string()),
  opinions: z.array(z.string()),
  risks: z.array(z.object({ risk: z.string(), severity: z.enum(["low", "medium", "high"]) })),
  missingInformation: z.array(z.string()),
  staleSourceIds: z.array(z.number().int()),
  rationale: z.string(),
  confidence: z.enum(["low", "medium", "high"]),
});

/**
 * LIVE provider using Claude with Anthropic's server-side web search.
 * Phase 1 searches the web; every URL we keep comes from a web_search_tool_result block.
 * Phase 2 returns Zod-validated JSON that may cite only the numbered sources from phase 1, so
 * the model cannot introduce URLs, and uncited "facts" are demoted to assumptions.
 */
export class AnthropicResearchProvider implements ResearchProvider {
  readonly name = "anthropic";
  readonly mode = "live" as const;
  private client: Anthropic;
  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    this.client = new Anthropic({ apiKey, timeout: 180_000, maxRetries: 2 });
  }

  async research(symbol: string, ctx: ResearchContext): Promise<ResearchReport> {
    const retrievedAt = new Date().toISOString();
    const messages: Anthropic.MessageParam[] = [
      {
        role: "user",
        content:
          "Research NVIDIA Corporation (ticker NVDA) for a short, sourced treasury note. Use web search to find: " +
          "(1) the most recent quarterly results and guidance, (2) material news from the last 30 days, " +
          "(3) key risks (export controls, concentration, valuation). Report only what the sources say, with dates. " +
          "If you cannot find something, say so explicitly.",
      },
    ];
    let notes = "";
    const sources: Source[] = [];
    const seen = new Map<string, number>();
    for (let turn = 0; turn < 4; turn++) {
      const res = await this.client.messages.create({
        model: this.model,
        max_tokens: 8000,
        output_config: { effort: "medium" },
        tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 6 }],
        messages,
      });
      if (res.stop_reason === "refusal") throw new Error("The research model declined the request.");
      for (const block of res.content) {
        if (block.type === "text") notes += `${block.text}\n`;
        if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
          for (const r of block.content) {
            if (r.type !== "web_search_result" || seen.has(r.url)) continue;
            const id = sources.length + 1;
            seen.set(r.url, id);
            sources.push({
              id,
              title: r.title || r.url,
              url: r.url,
              retrievedAt,
              pageAge: r.page_age ?? null,
              stale: staleFromPageAge(r.page_age ?? null),
              origin: "web-search",
            });
          }
        }
      }
      if (res.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: res.content });
    }
    if (sources.length === 0) throw new Error("Web search returned no sources; refusing to produce an uncited report.");

    const { qty, cost, constraints, failed } = evaluateConstraints(ctx);
    const sourceList = sources.map((s) => `[${s.id}] ${s.title} (${s.url}) page age: ${s.pageAge ?? "unknown"}`).join("\n");
    const parsed = await this.client.messages.parse({
      model: this.model,
      max_tokens: 8000,
      output_config: { effort: "medium", format: zodOutputFormat(SynthesisSchema) },
      messages: [
        {
          role: "user",
          content:
            `Write a structured research note on NVIDIA for an autonomous treasury agent.\n\n` +
            `RESEARCH NOTES (from web search):\n${notes}\n\nNUMBERED SOURCES (the only sources you may cite):\n${sourceList}\n\n` +
            `Rules: every fact must cite one or more source ids from the list. Do not invent numbers, dates, prices or sources. ` +
            `Put anything uncited into assumptions or opinions. List information you could not find under missingInformation. ` +
            `List source ids older than 30 days or of unknown age that you relied on under staleSourceIds.\n\n` +
            `Context: the agent will hold NVDA-DEMO, a testnet MOCK token, not real NVIDIA stock. The proposed action is to buy ` +
            `${formatStock(qty)} tokens at a test price of ${formatUsd(ctx.marketPrice)} (${formatUsd(cost)}) and protect them with a fully ` +
            `collateralised ${formatUsd(SCENARIO.strike)} put. Hard constraints already evaluated by code: ` +
            constraints.map((c) => `${c.check}: ${c.passed ? "pass" : "FAIL"} (${c.detail})`).join("; ") +
            `. Write the rationale accordingly. Confidence should reflect source quality.`,
        },
      ],
    });
    if (parsed.stop_reason === "refusal") throw new Error("The research model declined the synthesis request.");
    const out = parsed.parsed_output;
    if (!out) throw new Error("The research model did not return valid structured output.");

    const valid = new Set(sources.map((s) => s.id));
    const facts: ResearchReport["facts"] = [];
    const assumptions = [...out.assumptions];
    for (const f of out.facts) {
      const ids = f.sourceIds.filter((i) => valid.has(i));
      if (ids.length) facts.push({ statement: f.statement, sourceIds: ids });
      else assumptions.push(`(Unsourced, moved from facts) ${f.statement}`);
    }
    const staleSources = [
      ...new Set([...out.staleSourceIds.filter((i) => valid.has(i)), ...sources.filter((s) => s.stale).map((s) => s.id)]),
    ];
    const missing = [...out.missingInformation];
    if (ctx.officialListingError) missing.push(`Official Tokenized Stocks API data: ${ctx.officialListingError}`);

    return ResearchReportSchema.parse({
      id: randomUUID(),
      symbol,
      subject: "NVIDIA Corporation (reference company for the NVDA-DEMO mock)",
      generatedAt: new Date().toISOString(),
      mode: "live",
      provider: this.name,
      model: this.model,
      summary: out.summary,
      facts,
      assumptions,
      opinions: out.opinions,
      risks: out.risks,
      missingInformation: missing,
      staleSources,
      sources,
      recommendation: {
        action: failed.length ? "reject" : "buy-and-protect",
        stockQuantity: qty.toString(),
        estimatedCost: cost.toString(),
        rationale: out.rationale,
        constraints,
        rejectedReason: failed.length ? failed.map((f) => `${f.check}: ${f.detail}`).join("; ") : null,
      },
      confidence: out.confidence,
      referenceListing: officialListingSummary(ctx),
      disclaimer: RESEARCH_DISCLAIMER,
    } satisfies ResearchReport);
  }
}

/**
 * LIVE provider using Google Gemini with Google Search grounding (REST, no extra SDK).
 * Phase 1: grounded search. Every URL we keep comes from groundingMetadata.groundingChunks.
 * Phase 2: JSON constrained by responseJsonSchema and validated with Zod; it may cite only the
 * numbered sources from phase 1, and uncited "facts" are demoted to assumptions.
 */
let groundingUnavailableUntil = 0;
const FALLBACK_GEMINI_MODEL = "gemini-flash-lite-latest";
const unhealthyUntil = new Map<string, number>();

export class GeminiResearchProvider implements ResearchProvider {
  readonly name = "gemini";
  readonly mode = "live" as const;
  private readonly base = "https://generativelanguage.googleapis.com/v1beta/models";
  constructor(
    private readonly apiKey: string,
    readonly model: string,
  ) {
    this.usedModel = model;
  }

  /** Model actually used for the last successful call (may be the fallback). */
  usedModel = "";

  private async generate(body: unknown): Promise<GeminiResponse> {
    // Transient failures (network errors, timeouts, HTTP 500/503 "high demand") mark a model as
    // unhealthy for 10 minutes and move on to the lighter fallback model. HTTP 4xx is not retried.
    const candidates = [...new Set([this.model, FALLBACK_GEMINI_MODEL])];
    const healthy = candidates.filter((m) => (unhealthyUntil.get(m) ?? 0) < Date.now());
    const order = healthy.length ? healthy : candidates;
    let last: unknown;
    for (const model of order) {
      try {
        const r = await this.generateOnce(body, model);
        this.usedModel = model;
        return r;
      } catch (e) {
        last = e;
        const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
        if (!/fetch failed|TimeoutError|aborted|HTTP 50[0-4]/.test(msg)) throw e;
        unhealthyUntil.set(model, Date.now() + 10 * 60_000);
      }
    }
    throw last;
  }

  private async generateOnce(body: unknown, model: string): Promise<GeminiResponse> {
    const res = await fetch(`${this.base}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
    const json = (await res.json().catch(() => ({}))) as GeminiResponse & { error?: { message?: string } };
    if (!res.ok) throw new Error(`Gemini API error (HTTP ${res.status}): ${json.error?.message ?? "unknown"}`);
    const finish = json.candidates?.[0]?.finishReason;
    if (finish === "SAFETY" || finish === "PROHIBITED_CONTENT") throw new Error("The research model declined the request.");
    return json;
  }

  async research(symbol: string, ctx: ResearchContext): Promise<ResearchReport> {
    if (Date.now() < groundingUnavailableUntil) return this.researchFromFeeds(symbol, ctx);
    try {
      return await this.researchGrounded(symbol, ctx);
    } catch (e) {
      // Free-tier keys often have no Google Search grounding quota (HTTP 429). Fall back to sources
      // the server retrieves itself from public news feeds; Gemini may cite only those.
      if (!(e instanceof Error) || !/HTTP 429/.test(e.message)) throw e;
      groundingUnavailableUntil = Date.now() + 60 * 60_000;
      return this.researchFromFeeds(symbol, ctx);
    }
  }

  private async researchFromFeeds(symbol: string, ctx: ResearchContext): Promise<ResearchReport> {
    const sources = await fetchNewsSources();
    if (sources.length === 0) throw new Error("Could not retrieve any news sources; refusing to produce an uncited report.");
    const notes =
      "Retrieved news items (headline, publisher, date). Only headlines and summaries were retrieved, not full articles:\n" +
      sources.map((s) => `[${s.id}] ${s.title} (${s.pageAge ?? "date unknown"})${s.summary ? ` — ${s.summary}` : ""}`).join("\n");
    const out = await this.synthesize(notes, sources, ctx, "retrieved news feeds");
    const report = assembleLiveReport({ symbol, provider: this.name, model: this.usedModel, sources, out, ctx, ...evaluateConstraints(ctx) });
    report.missingInformation.push("Google Search grounding unavailable for this API key (quota); research used headlines and summaries from public news feeds, not full articles.");
    return ResearchReportSchema.parse(report);
  }

  private async synthesize(notes: string, sources: Source[], ctx: ResearchContext, origin: string) {
    const { qty, cost, constraints } = evaluateConstraints(ctx);
    const sourceList = sources.map((s) => `[${s.id}] ${s.title} (${s.url})`).join("\n");
    const synth = await this.generate({
      contents: [
        {
          role: "user",
          parts: [
            {
              text:
                `Write a structured research note on NVIDIA for an autonomous treasury agent.\n\n` +
                `RESEARCH NOTES (from ${origin}):\n${notes}\n\nNUMBERED SOURCES (the only sources you may cite):\n${sourceList}\n\n` +
                `Rules: every fact must cite one or more source ids from the list and must be supported by that source's text above. ` +
                `Do not invent numbers, dates, prices or sources. Put anything uncited into assumptions or opinions. ` +
                `List information you could not find under missingInformation. List source ids older than 30 days under staleSourceIds.\n\n` +
                `Context: the agent will hold NVDA-DEMO, a testnet MOCK token, not real NVIDIA stock. Proposed action: buy ` +
                `${formatStock(qty)} tokens at a test price of ${formatUsd(ctx.marketPrice)} (${formatUsd(cost)}) and protect them with a fully ` +
                `collateralised ${formatUsd(SCENARIO.strike)} put. Hard constraints already evaluated by code: ` +
                constraints.map((c) => `${c.check}: ${c.passed ? "pass" : "FAIL"} (${c.detail})`).join("; ") +
                `. Write the rationale accordingly. Confidence should reflect source quality.`,
            },
          ],
        },
      ],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: z.toJSONSchema(SynthesisSchema), thinkingConfig: { thinkingLevel: "low" } },
    });
    const text = (synth.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new Error("The research model did not return valid JSON.");
    }
    const parsed = SynthesisSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`The research model's output failed validation: ${parsed.error.issues[0]?.message ?? "invalid"}`);
    return parsed.data;
  }

  private async researchGrounded(symbol: string, ctx: ResearchContext): Promise<ResearchReport> {
    const retrievedAt = new Date().toISOString();
    const search = await this.generate({
      contents: [
        {
          role: "user",
          parts: [
            {
              text:
                "Research NVIDIA Corporation (ticker NVDA) for a short, sourced treasury note. Use Google Search to find: " +
                "(1) the most recent quarterly results and guidance, (2) material news from the last 30 days, " +
                "(3) key risks (export controls, customer concentration, valuation). Report only what the sources say, " +
                "with dates. If you cannot find something, say so explicitly.",
            },
          ],
        },
      ],
      tools: [{ google_search: {} }],
    });
    const cand = search.candidates?.[0];
    const notes = (cand?.content?.parts ?? []).map((p) => p.text ?? "").join("\n");
    const chunks = cand?.groundingMetadata?.groundingChunks ?? [];
    const sources: Source[] = [];
    const seen = new Set<string>();
    for (const ch of chunks) {
      const uri = ch.web?.uri;
      if (!uri) continue;
      const url = await resolveRedirect(uri);
      if (seen.has(url)) continue;
      seen.add(url);
      sources.push({ id: sources.length + 1, title: ch.web?.title || new URL(url).hostname, url, retrievedAt, pageAge: null, stale: null, origin: "web-search" });
    }
    if (sources.length === 0) throw new Error("Google Search grounding returned no sources; refusing to produce an uncited report.");
    const out = await this.synthesize(notes, sources, ctx, "Google Search");
    return assembleLiveReport({ symbol, provider: this.name, model: this.usedModel, sources, out, ctx, ...evaluateConstraints(ctx) });
  }
}

const FEEDS = [
  { url: "https://news.google.com/rss/search?q=NVIDIA%20NVDA%20when:30d&hl=en-US&gl=US&ceid=US:en", max: 12 },
  { url: "https://nvidianews.nvidia.com/releases.xml", max: 6 },
];

const decodeXml = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Real, dated items from public RSS feeds. Every URL comes from the feed itself. */
export async function fetchNewsSources(): Promise<(Source & { summary?: string })[]> {
  const retrievedAt = new Date().toISOString();
  const out: (Source & { summary?: string })[] = [];
  const seen = new Set<string>();
  for (const feed of FEEDS) {
    let xml = "";
    try {
      const r = await fetch(feed.url, { headers: { "user-agent": "Mozilla/5.0 (Bounded research agent)" }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) continue;
      xml = await r.text();
    } catch {
      continue;
    }
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 40);
    let taken = 0;
    for (const [, item] of items) {
      if (taken >= feed.max) break;
      const tag = (t: string) => item?.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1];
      const title = tag("title");
      const link = tag("link");
      if (!title || !link) continue;
      const url = decodeXml(link);
      if (!/^https?:\/\//.test(url) || seen.has(url)) continue;
      const pub = tag("pubDate") ? decodeXml(tag("pubDate")!) : null;
      const ts = pub ? Date.parse(pub) : Number.NaN;
      if (Number.isFinite(ts) && Date.now() - ts > 45 * 24 * 3600 * 1000) continue;
      seen.add(url);
      const desc = tag("description");
      out.push({
        id: out.length + 1,
        title: decodeXml(title),
        url,
        retrievedAt,
        pageAge: Number.isFinite(ts) ? new Date(ts).toISOString().slice(0, 10) : null,
        stale: Number.isFinite(ts) ? Date.now() - ts > 30 * 24 * 3600 * 1000 : null,
        origin: "news-feed",
        summary: desc ? decodeXml(desc).slice(0, 280) : undefined,
      });
      taken++;
    }
  }
  return out;
}

interface GeminiResponse {
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string }[] };
    groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] };
  }[];
}

/** Grounding URLs are Google redirect links; follow one hop to show the real source URL. */
async function resolveRedirect(uri: string): Promise<string> {
  try {
    const r = await fetch(uri, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(8_000) });
    const loc = r.headers.get("location");
    if (loc && /^https?:\/\//.test(loc)) return loc;
  } catch {
    /* keep the redirect link, which still works */
  }
  return uri;
}

function assembleLiveReport(a: {
  symbol: string;
  provider: string;
  model: string;
  sources: Source[];
  out: z.infer<typeof SynthesisSchema>;
  ctx: ResearchContext;
  qty: bigint;
  cost: bigint;
  constraints: ReturnType<typeof evaluateConstraints>["constraints"];
  failed: ReturnType<typeof evaluateConstraints>["failed"];
}): ResearchReport {
  // Strip helper-only fields (e.g. feed summaries) before validation.
  a.sources = a.sources.map(({ id, title, url, retrievedAt, pageAge, stale, origin }) => ({ id, title, url, retrievedAt, pageAge, stale, origin }));
  const valid = new Set(a.sources.map((s) => s.id));
  const facts: ResearchReport["facts"] = [];
  const assumptions = [...a.out.assumptions];
  for (const f of a.out.facts) {
    const ids = f.sourceIds.filter((i) => valid.has(i));
    if (ids.length) facts.push({ statement: f.statement, sourceIds: ids });
    else assumptions.push(`(Unsourced, moved from facts) ${f.statement}`);
  }
  const missing = [...a.out.missingInformation];
  if (a.ctx.officialListingError) missing.push(`Official Tokenized Stocks API data: ${a.ctx.officialListingError}`);
  return ResearchReportSchema.parse({
    id: randomUUID(),
    symbol: a.symbol,
    subject: "NVIDIA Corporation (reference company for the NVDA-DEMO mock)",
    generatedAt: new Date().toISOString(),
    mode: "live",
    provider: a.provider,
    model: a.model,
    summary: a.out.summary,
    facts,
    assumptions,
    opinions: a.out.opinions,
    risks: a.out.risks,
    missingInformation: missing,
    staleSources: [...new Set([...a.out.staleSourceIds.filter((i) => valid.has(i)), ...a.sources.filter((s) => s.stale).map((s) => s.id)])],
    sources: a.sources,
    recommendation: {
      action: a.failed.length ? "reject" : "buy-and-protect",
      stockQuantity: a.qty.toString(),
      estimatedCost: a.cost.toString(),
      rationale: a.out.rationale,
      constraints: a.constraints,
      rejectedReason: a.failed.length ? a.failed.map((f) => `${f.check}: ${f.detail}`).join("; ") : null,
    },
    confidence: a.out.confidence,
    referenceListing: officialListingSummary(a.ctx),
    disclaimer: RESEARCH_DISCLAIMER,
  } satisfies ResearchReport);
}

function staleFromPageAge(pageAge: string | null): boolean | null {
  if (!pageAge) return null;
  const t = Date.parse(pageAge);
  if (Number.isFinite(t)) return Date.now() - t > 30 * 24 * 3600 * 1000;
  const m = pageAge.match(/(\d+)\s*(day|week|month|year)/i);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] ?? "").toLowerCase();
  const days = unit === "day" ? n : unit === "week" ? n * 7 : unit === "month" ? n * 30 : n * 365;
  return days > 30;
}

/** Pick the provider. Never silently swaps a failed live call for fixtures: callers see the error. */
export function researchProvider(): ResearchProvider {
  const env = getEnv();
  const choice = researchProviderName();
  if (choice === "gemini") {
    if (!env.GEMINI_API_KEY) throw new Error("RESEARCH_PROVIDER=gemini but GEMINI_API_KEY is not set.");
    return new GeminiResearchProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL);
  }
  if (choice === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) throw new Error("RESEARCH_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set.");
    return new AnthropicResearchProvider(env.ANTHROPIC_API_KEY, env.ANTHROPIC_MODEL);
  }
  return new FixtureResearchProvider();
}

/** auto: Gemini if its key is set, else Claude if its key is set, else labelled fixtures. */
export function researchProviderName(): "gemini" | "anthropic" | "fixture" {
  const env = getEnv();
  if (env.RESEARCH_PROVIDER !== "auto") return env.RESEARCH_PROVIDER;
  if (env.GEMINI_API_KEY) return "gemini";
  if (env.ANTHROPIC_API_KEY) return "anthropic";
  return "fixture";
}

export function researchModelName(): string | null {
  const p = researchProviderName();
  return p === "gemini" ? getEnv().GEMINI_MODEL : p === "anthropic" ? getEnv().ANTHROPIC_MODEL : null;
}
