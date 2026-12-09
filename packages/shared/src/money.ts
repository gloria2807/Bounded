/**
 * Integer-only money helpers. Every onchain amount in Bounded is a bigint in base units:
 *   USD (tUSD / USDC): 6 decimals      -> 1_600_000_000n = $1,600.00
 *   Stock (NVDA-DEMO): 18 decimals     -> 10n * 10n**18n = 10 tokens
 *   Prices / strikes: USD base units per ONE whole stock token (1e18 units)
 * JavaScript numbers are never used for balances, collateral, debt, premiums, LTV or splits.
 */

export const USD_DECIMALS = 6;
export const STOCK_DECIMALS = 18;
export const USD_UNIT = 10n ** 6n;
export const STOCK_UNIT = 10n ** 18n;
export const WAD = 10n ** 18n;
export const BPS = 10_000n;

export function usd(whole: number | bigint | string): bigint {
  return parseUnits(String(whole), USD_DECIMALS);
}

export function stockUnits(whole: number | bigint | string): bigint {
  return parseUnits(String(whole), STOCK_DECIMALS);
}

/** Parse a decimal string into base units without floating point. Throws on malformed input. */
export function parseUnits(value: string, decimals: number): bigint {
  const v = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(v)) throw new Error(`Invalid decimal amount: "${value}"`);
  const negative = v.startsWith("-");
  const [intPart = "0", frac = ""] = (negative ? v.slice(1) : v).split(".");
  if (frac.length > decimals) throw new Error(`Too many decimal places (max ${decimals}): "${value}"`);
  const result = BigInt(intPart) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
  return negative ? -result : result;
}

/** Exact decimal string, trailing zeros trimmed to `minFraction`. */
export function formatUnits(value: bigint, decimals: number, minFraction = 0): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const base = 10n ** BigInt(decimals);
  const int = abs / base;
  let frac = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  if (frac.length < minFraction) frac = frac.padEnd(minFraction, "0");
  return `${negative ? "-" : ""}${int.toString()}${frac ? `.${frac}` : ""}`;
}

function groupThousands(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Display a USD base-unit amount: $1,600.00. Rounds half-up to `fractionDigits` for DISPLAY ONLY.
 * Amounts below one cent keep up to 6 decimals so tiny x402 splits ($0.01 / $0.025) stay honest.
 */
export function formatUsd(value: bigint, opts: { fractionDigits?: number; sign?: boolean } = {}): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  let digits = opts.fractionDigits ?? 2;
  // Small amounts that are not whole cents ($0.005, $0.025) keep their exact sub-cent digits.
  // Up to 4 decimals for amounts under $1 (shown trimmed), 6 below a hundredth of a cent.
  if (opts.fractionDigits === undefined && abs > 0n && abs < 1_000_000n && abs % 10_000n !== 0n) digits = abs < 100n ? 6 : 4;
  const scale = 10n ** BigInt(USD_DECIMALS - digits);
  const rounded = digits >= USD_DECIMALS ? abs : (abs + scale / 2n) / scale;
  const s = rounded.toString().padStart(digits + 1, "0");
  const intPart = s.slice(0, s.length - digits) || "0";
  let fracPart = digits > 0 ? s.slice(s.length - digits) : "";
  if (digits > 2) fracPart = fracPart.replace(/0+$/, "").padEnd(2, "0");
  const body = `$${groupThousands(intPart)}${fracPart ? `.${fracPart}` : ""}`;
  if (negative) return `-${body}`;
  return opts.sign && value > 0n ? `+${body}` : body;
}

/** Display a stock base-unit amount, e.g. "10" or "10.5". */
export function formatStock(value: bigint, maxFraction = 4): string {
  const exact = formatUnits(value, STOCK_DECIMALS);
  const [i = "0", f] = exact.split(".");
  const frac = f ? f.slice(0, maxFraction).replace(/0+$/, "") : "";
  return `${groupThousands(i)}${frac ? `.${frac}` : ""}`;
}

/** value of `qty` stock units at `pricePerToken` (USD units per whole token), floor-rounded. */
export function stockValue(qty: bigint, pricePerToken: bigint): bigint {
  return (qty * pricePerToken) / STOCK_UNIT;
}

/** Strike obligation, ceil-rounded, mirroring CollateralisedPut.requiredCollateral. */
export function strikeObligation(qty: bigint, strike: bigint): bigint {
  return (qty * strike + STOCK_UNIT - 1n) / STOCK_UNIT;
}

export function applyBps(amount: bigint, bps: bigint): bigint {
  return (amount * bps) / BPS;
}

/** Mirrors CreditPool.creditLimit: protectedValue x LTV x (1 - haircut), each step floor-rounded. */
export function creditLimitFor(protectedValue: bigint, maxLtvBps: bigint, haircutBps = 0n): bigint {
  return applyBps(applyBps(protectedValue, maxLtvBps), BPS - haircutBps);
}

/** Mirrors RevenueSplitter.preview. */
export function previewSplit(amount: bigint, debt: bigint, reserveBps = 2_000n, repaymentBps = 5_000n) {
  const toReserve = applyBps(amount, reserveBps);
  const repayTarget = debt > 0n ? applyBps(amount, repaymentBps) : 0n;
  const toRepayment = repayTarget < debt ? repayTarget : debt;
  const toTreasury = amount - toReserve - toRepayment;
  return { toReserve, toRepayment, toTreasury };
}

/** Percentage string from basis points, e.g. 7000n -> "70%". */
export function formatBps(bps: bigint | number): string {
  const b = BigInt(bps);
  return `${formatUnits(b, 2)}%`;
}

/** Scale a raw B20 amount by a WAD multiplier: raw x multiplier / 1e18 (as B20 balanceOfUI does). */
export function applyMultiplier(raw: bigint, multiplierWad: bigint): bigint {
  return (raw * multiplierWad) / WAD;
}
