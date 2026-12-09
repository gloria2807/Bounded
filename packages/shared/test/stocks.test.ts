import { describe, expect, it } from "vitest";
import {
  TokenizedStockService,
  TokenizedStocksApiError,
  normalizeToken,
  navFreshness,
  assemblePosition,
  isNavUsableAsReference,
  API_CAPABILITIES,
} from "../src/stocks";

const NOW = new Date("2026-11-14T12:00:00Z");
const A1 = "0x1111111111111111111111111111111111111111";
const A2 = "0x2222222222222222222222222222222222222222";
const A3 = "0x3333333333333333333333333333333333333333";

function mockFetch(pages: Record<string, unknown>, status = 200) {
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(url);
    const token = new URL(url).searchParams.get("page_token") ?? "first";
    const body = pages[token];
    return new Response(JSON.stringify(body ?? {}), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("TokenizedStockService discovery", () => {
  it("follows next_page_token until all records are retrieved", async () => {
    const { f, calls } = mockFetch({
      first: { tokens: [{ contract_address: A1, symbol: "AAA" }], next_page_token: "p2" },
      p2: { tokens: [{ contract_address: A2, symbol: "BBB" }], next_page_token: "p3" },
      p3: { tokens: [{ contract_address: A3, symbol: "CCC" }] },
    });
    const svc = new TokenizedStockService({ fetchImpl: f, now: () => NOW, pageSize: 1 });
    const r = await svc.listAllStocks();
    expect(r.pages).toBe(3);
    expect(r.assets.map((a) => a.contractAddress)).toEqual([A1, A2, A3]);
    expect(calls[1]).toContain("page_token=p2");
    expect(calls.every((c) => c.includes("page_size=1"))).toBe(true);
  });

  it("identifies tokens by address, de-duplicates, and skips records with no valid address", async () => {
    const { f } = mockFetch({
      first: {
        tokens: [
          { contract_address: A1, symbol: "SAME" },
          { contract_address: A2, symbol: "SAME" },
          { contract_address: A1.toUpperCase().replace("0X", "0x"), symbol: "DUP" },
          { symbol: "NOADDR" },
          { contract_address: "not-an-address" },
        ],
      },
    });
    const r = await new TokenizedStockService({ fetchImpl: f, now: () => NOW }).listAllStocks();
    expect(r.assets).toHaveLength(2);
    expect(r.skipped).toBe(2);
  });

  it("surfaces API errors with their code instead of returning fake data", async () => {
    const f = (async () =>
      new Response(JSON.stringify({ code: 14, message: "data is temporarily unavailable" }), { status: 503 })) as unknown as typeof fetch;
    const svc = new TokenizedStockService({ fetchImpl: f });
    await expect(svc.listAllStocks()).rejects.toMatchObject({ status: 503, code: 14 });
  });

  it("reports network failures as errors", async () => {
    const f = (async () => {
      throw new Error("getaddrinfo ENOTFOUND");
    }) as unknown as typeof fetch;
    await expect(new TokenizedStockService({ fetchImpl: f }).listAllStocks()).rejects.toBeInstanceOf(TokenizedStocksApiError);
  });

  it("is honest about what the API cannot do", () => {
    expect(API_CAPABILITIES.trading).toBe(false);
    expect(API_CAPABILITIES.execution).toBe(false);
    expect(API_CAPABILITIES.walletBalances).toBe(false);
    expect(API_CAPABILITIES.costBasis).toBe(false);
  });
});

describe("missing metadata and NAV", () => {
  it("missing metadata does not break normalization", () => {
    const a = normalizeToken({ contract_address: A1 }, NOW)!;
    expect(a.symbol).toBeNull();
    expect(a.name).toBeNull();
    expect(a.multiplier).toBeNull();
    expect(a.pausedFeatures).toEqual([]);
    expect(a.missingFields).toContain("symbol");
    expect(a.missingFields).toContain("nav_price");
  });

  it("wrong-typed fields are dropped rather than crashing", () => {
    const a = normalizeToken({ contract_address: A1, multiplier: "abc", nav_price: "1.0", decimals: "18" }, NOW)!;
    expect(a.multiplier).toBeNull();
    expect(a.nav.price).toBeNull();
    expect(a.decimals).toBe(18);
  });

  it("missing NAV never produces a price", () => {
    const n = navFreshness(undefined, "2026-11-14T11:00:00Z", NOW);
    expect(n.status).toBe("missing");
    expect(n.price).toBeNull();
    expect(isNavUsableAsReference(n)).toBe(false);
  });

  it("zero or negative NAV is treated as missing", () => {
    expect(navFreshness(0, "2026-11-14T11:00:00Z", NOW).status).toBe("missing");
    expect(navFreshness(-5, "2026-11-14T11:00:00Z", NOW).status).toBe("missing");
  });

  it("stale NAV is flagged", () => {
    const n = navFreshness(181.2, "2026-11-12T12:00:00Z", NOW, 26 * 3600);
    expect(n.status).toBe("stale");
    expect(n.ageSeconds).toBe(48 * 3600);
    expect(isNavUsableAsReference(n)).toBe(false);
  });

  it("NAV without a timestamp is not trusted as current", () => {
    expect(navFreshness(181.2, undefined, NOW).status).toBe("stale");
  });

  it("fresh NAV within the bound", () => {
    const n = navFreshness(181.2, "2026-11-14T11:30:00Z", NOW, 3600);
    expect(n.status).toBe("fresh");
    expect(n.disclaimer).toMatch(/not a live bid\/ask/);
  });

  it("transfer pauses are surfaced", () => {
    const a = normalizeToken({ contract_address: A1, paused_features: [1, "3"] }, NOW)!;
    expect(a.pausedFeatures).toEqual([1, 3]);
  });
});

describe("B20 multiplier-aware balances", () => {
  const base = {
    token: A1 as `0x${string}`,
    holder: A2 as `0x${string}`,
    name: "X",
    symbol: "X",
    decimals: 18,
    totalSupply: 0n,
    errors: [] as string[],
  };

  it("prefers onchain balanceOfUI", () => {
    const p = assemblePosition({ ...base, rawBalance: 10n * 10n ** 18n, multiplier: 10n ** 18n, balanceOfUI: 99n });
    expect(p.shareEquivalent).toBe(99n);
    expect(p.shareEquivalentSource).toBe("balanceOfUI");
  });

  it("multiplier change updates the share-equivalent balance", () => {
    const raw = 10n * 10n ** 18n;
    const before = assemblePosition({ ...base, rawBalance: raw, multiplier: 10n ** 18n, balanceOfUI: null });
    const after = assemblePosition({ ...base, rawBalance: raw, multiplier: 105n * 10n ** 16n, balanceOfUI: null });
    expect(before.shareEquivalent).toBe(10n * 10n ** 18n);
    expect(after.shareEquivalent).toBe(105n * 10n ** 17n);
    expect(after.shareEquivalentSource).toBe("derived-from-multiplier");
  });

  it("does not invent a share balance when nothing can be read", () => {
    const p = assemblePosition({ ...base, rawBalance: null, multiplier: null, balanceOfUI: null });
    expect(p.shareEquivalent).toBeNull();
    expect(p.shareEquivalentSource).toBe("unavailable");
  });
});

describe("live API record shape (captured 2026-11-15)", () => {
  // Abbreviated real record from GET /v1/tokenized-stocks; description omitted.
  const live = {
    contract_address: "0xb20000000000000000000078ee7ce2fE4908108C",
    symbol: "NVDAc",
    name: "NVIDIA Corporation",
    decimals: 8,
    multiplier: 1.0005379395763694,
    nav_price: 160.76543559,
    nav_price_updated_at: "2026-11-13T23:36:23Z",
  };
  it("parses the real symbol suffix, multiplier and NAV", () => {
    const a = normalizeToken(live, new Date("2026-11-15T12:00:00Z"))!;
    expect(a.symbol).toBe("NVDAc");
    expect(a.multiplier).toBeGreaterThan(1); // one token is not one share
    expect(a.nav.status).toBe("stale"); // weekend: feed holds Friday's value
    expect(a.decimals).toBe(8);
  });
});
