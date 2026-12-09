import { z } from "zod";
import type { Address, PublicClient } from "viem";
import { applyMultiplier, WAD } from "./money";

/**
 * TokenizedStockService
 * ---------------------
 * Integration with the official, READ-ONLY Base Tokenized Stocks API
 * (https://docs.base.org/sdks/tokenized-stocks/overview). The API discovers Coinbase-issued
 * tokenized stocks and returns metadata, supply, multipliers, NAV reference values, corporate
 * actions and prospectuses. It does NOT trade, execute, transfer, mint, redeem or custody, and it
 * has no wallet-specific data: balances must be read onchain (see readB20Position).
 *
 * Concerns are deliberately separated:
 *   discovery        listAllStocks()           (paginates with next_page_token until exhausted)
 *   metadata         getMetadata(), getTotalSupply(), getChains()
 *   reference price  navReference() + navFreshness()   (NAV is NOT an executable bid/ask)
 *   corporate action getCorporateAction(), prospectusUrl()
 *   balances         readB20Position()          (onchain, multiplier-aware)
 *   capabilities     API_CAPABILITIES           (what the API can and cannot do)
 */

export const TOKENIZED_STOCKS_API = "https://api.coinbase.com/v1/tokenized-stocks";

export const API_CAPABILITIES = {
  discovery: true,
  metadata: true,
  normalizedSupply: true,
  multipliers: true,
  navReference: true,
  corporateActions: true,
  prospectuses: true,
  trading: false,
  execution: false,
  transfers: false,
  issuance: false,
  minting: false,
  redemption: false,
  custody: false,
  walletBalances: false,
  costBasis: false,
} as const;

// ------------------------------------------------------------------ schemas
// Every field except the address is optional: the API omits default-valued scalars, empty arrays
// and unset timestamps, and we must never break or fabricate when something is missing.
const optStr = z.string().optional().catch(undefined);
const optNum = z.number().finite().optional().catch(undefined);

export const ApiTokenSchema = z.object({
  contract_address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  symbol: optStr,
  name: optStr,
  description: optStr,
  decimals: z.union([z.number().int(), z.string().regex(/^\d+$/).transform(Number)]).optional().catch(undefined),
  icon_url: optStr,
  total_supply: optNum,
  isin: optStr,
  adgm_isin: optStr,
  multiplier: optNum,
  paused_features: z.array(z.union([z.number(), z.string()]).transform(Number)).optional().catch(undefined),
  nav_price: optNum,
  nav_price_updated_at: optStr,
  first_mint_date: optStr,
});
export type ApiToken = z.infer<typeof ApiTokenSchema>;

export const ApiListResponseSchema = z.object({
  tokens: z.array(z.unknown()).optional().default([]),
  next_page_token: z.string().optional(),
});

export const CorporateActionSchema = z.object({
  id: optStr,
  uri: optStr,
  contract_address: optStr,
  symbol: optStr,
  description: optStr,
  status: optStr,
  announced_at: optStr,
  applied_at: optStr,
  multiplier_before: optNum,
  multiplier_after: optNum,
  announcements: z
    .array(
      z.object({
        announcement_id: optStr,
        description: optStr,
        tx_hash: optStr,
        block_number: optStr,
        block_time: optStr,
      }),
    )
    .optional()
    .catch(undefined),
});
export type CorporateAction = z.infer<typeof CorporateActionSchema>;

// ------------------------------------------------------------------ model
export type AssetKind = "official-coinbase-tokenized-stock" | "testnet-mock" | "reference-listing";
export type NavStatus = "fresh" | "stale" | "missing";

export interface StockAsset {
  kind: AssetKind;
  /** Identity is the contract address, never the ticker (metadata is mutable). */
  contractAddress: Address;
  chain: "Base";
  symbol: string | null;
  name: string | null;
  description: string | null;
  decimals: number | null;
  iconUrl: string | null;
  isin: string | null;
  adgmIsin: string | null;
  totalSupply: number | null;
  multiplier: number | null;
  pausedFeatures: number[];
  nav: NavReference;
  firstMintDate: string | null;
  missingFields: string[];
}

export interface NavReference {
  /** Reference value as returned by the API (display only, never used to authorise credit). */
  price: number | null;
  updatedAt: string | null;
  status: NavStatus;
  ageSeconds: number | null;
  maxAgeSeconds: number;
  disclaimer: string;
}

export const NAV_DISCLAIMER =
  "NAV is a Chainlink-based reference value, not a live bid/ask or execution price. It stops updating outside market hours and during pauses.";

export const ELIGIBILITY_DISCLAIMER =
  "Coinbase-issued tokenized stocks may be subject to eligibility and transfer policies. Holding a token approval does not guarantee a transfer will succeed. Shown here as read-only reference data; Bounded does not trade these assets.";

/** Default staleness bound: 26h covers the 24h Chainlink heartbeat during market hours plus slack. */
export const DEFAULT_NAV_MAX_AGE_SECONDS = 26 * 60 * 60;

export function navFreshness(
  price: number | null | undefined,
  updatedAt: string | null | undefined,
  now: Date,
  maxAgeSeconds = DEFAULT_NAV_MAX_AGE_SECONDS,
): NavReference {
  const base = { maxAgeSeconds, disclaimer: NAV_DISCLAIMER };
  if (price === null || price === undefined || !Number.isFinite(price) || price <= 0) {
    return { ...base, price: null, updatedAt: updatedAt ?? null, status: "missing", ageSeconds: null };
  }
  const t = updatedAt ? Date.parse(updatedAt) : Number.NaN;
  if (!Number.isFinite(t)) {
    // A price with no timestamp cannot be trusted as current.
    return { ...base, price, updatedAt: null, status: "stale", ageSeconds: null };
  }
  const age = Math.max(0, Math.floor((now.getTime() - t) / 1000));
  return { ...base, price, updatedAt: updatedAt ?? null, status: age > maxAgeSeconds ? "stale" : "fresh", ageSeconds: age };
}

/** True only when a NAV may be shown as a "current reference". Never true for authorising credit. */
export function isNavUsableAsReference(nav: NavReference): boolean {
  return nav.status === "fresh";
}

const TRACKED_FIELDS = ["symbol", "name", "decimals", "multiplier", "nav_price", "nav_price_updated_at", "total_supply"] as const;

export function normalizeToken(raw: unknown, now: Date, maxAgeSeconds = DEFAULT_NAV_MAX_AGE_SECONDS): StockAsset | null {
  const parsed = ApiTokenSchema.safeParse(raw);
  if (!parsed.success) return null; // no valid address -> cannot identify the asset safely
  const t = parsed.data;
  const missingFields = TRACKED_FIELDS.filter((f) => t[f] === undefined || t[f] === null || t[f] === "");
  return {
    kind: "official-coinbase-tokenized-stock",
    contractAddress: t.contract_address as Address,
    chain: "Base",
    symbol: t.symbol ?? null,
    name: t.name ?? null,
    description: t.description ?? null,
    decimals: t.decimals ?? null,
    iconUrl: t.icon_url ?? null,
    isin: t.isin ?? null,
    adgmIsin: t.adgm_isin ?? null,
    totalSupply: t.total_supply ?? null,
    multiplier: t.multiplier ?? null,
    pausedFeatures: t.paused_features ?? [],
    nav: navFreshness(t.nav_price, t.nav_price_updated_at, now, maxAgeSeconds),
    firstMintDate: t.first_mint_date ?? null,
    missingFields: [...missingFields],
  };
}

// ------------------------------------------------------------------ client
export class TokenizedStocksApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly code: number | null,
  ) {
    super(message);
    this.name = "TokenizedStocksApiError";
  }
}

export interface TokenizedStockServiceOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  pageSize?: number;
  maxPages?: number;
  navMaxAgeSeconds?: number;
  now?: () => Date;
}

export class TokenizedStockService {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly pageSize: number;
  private readonly maxPages: number;
  readonly navMaxAgeSeconds: number;
  private readonly now: () => Date;

  constructor(opts: TokenizedStockServiceOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? TOKENIZED_STOCKS_API).replace(/\/$/, "");
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.pageSize = opts.pageSize ?? 100;
    this.maxPages = opts.maxPages ?? 50;
    this.navMaxAgeSeconds = opts.navMaxAgeSeconds ?? DEFAULT_NAV_MAX_AGE_SECONDS;
    this.now = opts.now ?? (() => new Date());
  }

  private async getJson(path: string): Promise<unknown> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        signal: ctrl.signal,
        headers: { accept: "application/json" },
      });
      const text = await res.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      if (!res.ok) {
        const b = (body ?? {}) as { code?: number; message?: string };
        throw new TokenizedStocksApiError(
          b.message ?? `Tokenized Stocks API returned HTTP ${res.status}`,
          res.status,
          typeof b.code === "number" ? b.code : null,
        );
      }
      return body;
    } catch (e) {
      if (e instanceof TokenizedStocksApiError) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      throw new TokenizedStocksApiError(`Could not reach the Tokenized Stocks API: ${msg}`, null, null);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Discovery: follows next_page_token until it is omitted, keeping other params unchanged. */
  async listAllStocks(): Promise<{ assets: StockAsset[]; pages: number; skipped: number; fetchedAt: string }> {
    const assets: StockAsset[] = [];
    const seen = new Set<string>();
    let pageToken: string | undefined;
    let pages = 0;
    let skipped = 0;
    do {
      const qs = new URLSearchParams({ page_size: String(this.pageSize) });
      if (pageToken) qs.set("page_token", pageToken);
      const body = ApiListResponseSchema.parse(await this.getJson(`/?${qs.toString()}`));
      pages += 1;
      const now = this.now();
      for (const raw of body.tokens) {
        const a = normalizeToken(raw, now, this.navMaxAgeSeconds);
        if (!a) {
          skipped += 1;
          continue;
        }
        const key = a.contractAddress.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        assets.push(a);
      }
      pageToken = body.next_page_token || undefined;
    } while (pageToken && pages < this.maxPages);
    return { assets, pages, skipped, fetchedAt: this.now().toISOString() };
  }

  async getMetadata(ticker: string): Promise<StockAsset | null> {
    return normalizeToken(await this.getJson(`/metadata/${encodeURIComponent(ticker)}`), this.now(), this.navMaxAgeSeconds);
  }

  async getTotalSupply(contractAddress: Address): Promise<unknown> {
    return this.getJson(`/total-supply/${contractAddress}`);
  }

  async getChains(): Promise<unknown> {
    return this.getJson(`/chains`);
  }

  async getCorporateAction(id: string): Promise<CorporateAction> {
    return CorporateActionSchema.parse(await this.getJson(`/corporate-actions/${encodeURIComponent(id)}`));
  }

  /** The API answers with a 302 redirect to the PDF; link to the endpoint itself. */
  prospectusUrl(ticker: string): string {
    return `${this.baseUrl}/prospectus/${encodeURIComponent(ticker)}`;
  }

  iconUrl(symbol: string): string {
    return `${this.baseUrl}/images/${encodeURIComponent(symbol)}`;
  }
}

// ------------------------------------------------------------------ onchain B20 reading
export const B20_READ_ABI = [
  { type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "totalSupply", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "multiplier", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "uiMultiplier", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "balanceOfUI", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "toUIAmount", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "fromUIAmount", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256" }] },
] as const;

export interface B20Position {
  token: Address;
  holder: Address;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  rawBalance: bigint | null;
  totalSupply: bigint | null;
  multiplier: bigint | null;
  /** Share-equivalent balance. From balanceOfUI() when available, otherwise raw x multiplier / 1e18. */
  shareEquivalent: bigint | null;
  shareEquivalentSource: "balanceOfUI" | "derived-from-multiplier" | "unavailable";
  readAt: string;
  errors: string[];
}

/** Read a holder's position onchain using the B20 multiplier-aware methods. Never uses the API. */
export async function readB20Position(client: PublicClient, token: Address, holder: Address): Promise<B20Position> {
  const calls = [
    { address: token, abi: B20_READ_ABI, functionName: "name" },
    { address: token, abi: B20_READ_ABI, functionName: "symbol" },
    { address: token, abi: B20_READ_ABI, functionName: "decimals" },
    { address: token, abi: B20_READ_ABI, functionName: "balanceOf", args: [holder] },
    { address: token, abi: B20_READ_ABI, functionName: "totalSupply" },
    { address: token, abi: B20_READ_ABI, functionName: "uiMultiplier" },
    { address: token, abi: B20_READ_ABI, functionName: "multiplier" },
    { address: token, abi: B20_READ_ABI, functionName: "balanceOfUI", args: [holder] },
  ] as const;
  const r = await client.multicall({ contracts: calls, allowFailure: true });
  const errors: string[] = [];
  const pick = <T>(i: number, label: string): T | null => {
    const x = r[i];
    if (x && x.status === "success") return x.result as T;
    errors.push(`${label}() unavailable`);
    return null;
  };
  const rawBalance = pick<bigint>(3, "balanceOf");
  const multiplier = pick<bigint>(5, "uiMultiplier") ?? pick<bigint>(6, "multiplier");
  const ui = pick<bigint>(7, "balanceOfUI");
  return assemblePosition({
    token,
    holder,
    name: pick<string>(0, "name"),
    symbol: pick<string>(1, "symbol"),
    decimals: (() => {
      const d = pick<number>(2, "decimals");
      return d === null ? null : Number(d);
    })(),
    rawBalance,
    totalSupply: pick<bigint>(4, "totalSupply"),
    multiplier,
    balanceOfUI: ui,
    errors,
  });
}

export function assemblePosition(p: {
  token: Address;
  holder: Address;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  rawBalance: bigint | null;
  totalSupply: bigint | null;
  multiplier: bigint | null;
  balanceOfUI: bigint | null;
  errors: string[];
}): B20Position {
  let shareEquivalent: bigint | null = null;
  let source: B20Position["shareEquivalentSource"] = "unavailable";
  if (p.balanceOfUI !== null) {
    shareEquivalent = p.balanceOfUI;
    source = "balanceOfUI";
  } else if (p.rawBalance !== null && p.multiplier !== null) {
    shareEquivalent = applyMultiplier(p.rawBalance, p.multiplier);
    source = "derived-from-multiplier";
  }
  return {
    token: p.token,
    holder: p.holder,
    name: p.name,
    symbol: p.symbol,
    decimals: p.decimals,
    rawBalance: p.rawBalance,
    totalSupply: p.totalSupply,
    multiplier: p.multiplier,
    shareEquivalent,
    shareEquivalentSource: source,
    readAt: new Date().toISOString(),
    errors: p.errors,
  };
}

export const ONE_WAD = WAD;
