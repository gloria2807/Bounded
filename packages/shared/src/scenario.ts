import { usd, stockUnits, strikeObligation, creditLimitFor, stockValue } from "./money";

/**
 * The weekend stress test. Every PRICE here is SIMULATED market data and is labelled as such
 * wherever it appears. Settlement amounts (strike, quantity, loan) are real onchain terms.
 *
 * The system settles in Circle's test USDC on Base Sepolia. Public faucets give ~20 USDC per claim,
 * so the position is 0.1 NVDA-DEMO: prices are realistic ($180 → $145, $160 strike) and every dollar
 * amount is 1/100th of a 10-share position ($16 protected, $11.20 limit, $8 loan).
 */
export const SIMULATION_LABEL = "Simulated market data";

export const SCENARIO = {
  stock: "NVDA-DEMO",
  quantity: stockUnits("0.1"),
  fridayPrice: usd(180), // simulated; also the MockStockMarket test execution price
  saturdayPrice: usd(145), // simulated
  strike: usd(160),
  premium: usd("0.24"), // 1.5% of the $16 notional, paid to the writer
  maxLtvBps: 7_000n,
  borrow: usd(8),
  overLimitRequest: usd(13),
  computeBill: usd("0.25"),
  conventionalLtvBps: 5_000n,
  putDurationSeconds: 7n * 24n * 3600n,
  loanDurationSeconds: 3n * 24n * 3600n,
  maturityBufferSeconds: 24n * 3600n,
  /** Balances the reset restores so every run starts identically. */
  targets: {
    treasury: usd(20),
    poolLiquidity: usd(10),
    writer: usd("16.5"),
    customer: usd("0.5"),
  },
} as const;

export interface MarketTick {
  label: string;
  day: "Friday" | "Saturday";
  marketStatus: "open" | "closed";
  price: bigint;
  simulated: true;
  note: string;
}

export const WEEKEND_TICKS: readonly MarketTick[] = [
  { label: "Fri 15:30", day: "Friday", marketStatus: "open", price: usd(180), simulated: true, note: "Friday close approaches" },
  { label: "Fri 16:00", day: "Friday", marketStatus: "open", price: usd(180), simulated: true, note: "Friday close" },
  { label: "Sat 09:00", day: "Saturday", marketStatus: "closed", price: usd(171), simulated: true, note: "Off-hours indication" },
  { label: "Sat 12:00", day: "Saturday", marketStatus: "closed", price: usd(158), simulated: true, note: "Negative headline (simulated)" },
  { label: "Sat 15:00", day: "Saturday", marketStatus: "closed", price: usd(145), simulated: true, note: "Simulated decline to $145" },
];

/** Derived numbers used by the UI explanations. Integer math only. */
export function scenarioMath(price: bigint) {
  const protectedValue = strikeObligation(SCENARIO.quantity, SCENARIO.strike); // $16
  const boundedLimit = creditLimitFor(protectedValue, SCENARIO.maxLtvBps); // $11.20
  const marketValue = stockValue(SCENARIO.quantity, price);
  const conventionalLimit = creditLimitFor(marketValue, SCENARIO.conventionalLtvBps);
  return { protectedValue, boundedLimit, marketValue, conventionalLimit };
}

/** Headline numbers, computed once for copy. */
export const STORY = (() => {
  const obligation = strikeObligation(SCENARIO.quantity, SCENARIO.strike);
  const limit = creditLimitFor(obligation, SCENARIO.maxLtvBps);
  const cost = stockValue(SCENARIO.quantity, SCENARIO.fridayPrice);
  return { obligation, limit, cost };
})();
