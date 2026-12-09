import { formatUsd, formatStock, formatBps, SCENARIO, scenarioMath, stockValue } from "@bounded/shared";
import type { SystemState } from "./state";

export interface Check {
  label: string;
  ok: boolean;
  detail: string;
}

export interface Assessment {
  at: string;
  simulatedPrice: bigint | null;
  referencePrice: bigint;
  declineBps: bigint;
  checks: Check[];
  options: { option: string; consequence: string }[];
  recommended: "none" | "pause-borrowing" | "exercise-put" | "pause-and-exercise" | "renew-or-repay";
  research: string;
  decision: string;
}

const fmtTime = (t: bigint) => (t > 0n ? new Date(Number(t) * 1000).toUTCString() : "n/a");

/**
 * Deterministic risk assessment over ONCHAIN state plus an (optional, clearly simulated) market
 * price. This is the agent's decision logic; the LLM only writes research. Contracts still enforce
 * every limit regardless of what this function concludes.
 */
export function assess(s: SystemState, simulatedPrice: bigint | null, pauseThresholdBps = 1_000n): Assessment {
  const now = s.blockTimestamp;
  const ref = SCENARIO.fridayPrice;
  const price = simulatedPrice ?? s.stock.marketPrice;
  const declineBps = price < ref ? ((ref - price) * 10_000n) / ref : 0n;
  const put = s.protection.activePut;
  const debt = s.credit.debt;
  const covered = s.balances.vaultStock;
  const expiry = s.protection.protectionExpiry;
  const timeToExpiry = expiry > now ? expiry - now : 0n;
  const maturityGap = put && s.credit.maturity > 0n ? put.expiry - s.credit.maturity : 0n;

  const checks: Check[] = [
    {
      label: "Protective put is valid",
      ok: Boolean(put?.validForVault),
      detail: put ? `Put #${put.id} is ${put.status}${put.validForVault ? " and held by the vault" : ""}` : "No active put",
    },
    {
      label: "Put has not expired",
      ok: timeToExpiry > 0n,
      detail: put ? `Expires ${fmtTime(put.expiry)} (${(timeToExpiry / 3600n).toString()}h left)` : "n/a",
    },
    {
      label: "Writer collateral fully locked",
      ok: Boolean(put && put.collateral >= (put.quantity * put.strike) / 10n ** 18n),
      detail: put ? `${formatUsd(put.collateral)} locked for ${formatStock(put.quantity)} x ${formatUsd(put.strike)}` : "n/a",
    },
    {
      label: "Vault holds the covered stock",
      ok: Boolean(put && covered >= put.quantity),
      detail: `${formatStock(covered)} NVDA-DEMO in the vault`,
    },
    {
      label: "Loan matures before protection ends (with buffer)",
      ok: debt === 0n || maturityGap >= s.credit.maturityBuffer,
      detail:
        debt === 0n
          ? "No loan outstanding"
          : `Loan due ${fmtTime(s.credit.maturity)}; gap to expiry ${(maturityGap / 3600n).toString()}h (min ${(s.credit.maturityBuffer / 3600n).toString()}h)`,
    },
  ];

  const pv = s.protection.protectedValue;
  const mv = stockValue(covered, price);
  const inTheMoney = Boolean(put && price < put.strike);
  const options = [
    {
      option: "Hold and keep repaying from revenue",
      consequence: `Debt ${formatUsd(debt)} stays open; the put keeps protecting until ${fmtTime(expiry)}, but must not be allowed to expire before the loan is repaid.`,
    },
    {
      option: "Exercise the put now",
      consequence: put
        ? `Deliver ${formatStock(put.quantity)} NVDA-DEMO and receive ${formatUsd(put.collateral)} (vs ${formatUsd(mv)} simulated market value). Debt repaid first, surplus to treasury.`
        : "Not available: no valid put.",
    },
    {
      option: "Sell at the simulated market price",
      consequence: `Would realise about ${formatUsd(mv)}, ${formatUsd(pv > mv ? pv - mv : 0n)} less than the put's contractual floor. (Bounded has no sell route; shown for comparison.)`,
    },
  ];

  let recommended: Assessment["recommended"] = "none";
  const shock = declineBps >= pauseThresholdBps;
  if (put && timeToExpiry > 0n && debt > 0n && timeToExpiry <= s.credit.maturityBuffer) recommended = "renew-or-repay";
  if (shock && !s.policy.borrowingPaused) recommended = "pause-borrowing";
  if (inTheMoney && put?.validForVault && debt > 0n) recommended = shock && !s.policy.borrowingPaused ? "pause-and-exercise" : "exercise-put";

  const m = scenarioMath(price);
  const research =
    (simulatedPrice !== null
      ? `SIMULATED market data: NVDA-DEMO moved from ${formatUsd(ref)} to ${formatUsd(price)} (${declineBps > 0n ? "-" : ""}${formatBps(declineBps)}). Market status in the scenario: closed. `
      : `Market reference: ${formatUsd(price)} (test execution price, onchain). `) +
    (put
      ? `The protective put ${put.validForVault ? "remains valid" : "is NOT valid"} with a ${formatUsd(put.strike)} strike on ${formatStock(put.quantity)} tokens, ${formatUsd(put.collateral)} locked by the writer. Protected value ${formatUsd(pv)}. `
      : "No protective put is active. ") +
    `Debt ${formatUsd(debt)}. A conventional 50% LTV line on market value would now allow ${formatUsd(m.conventionalLimit)}; Bounded's protected limit is ${formatUsd(s.credit.creditLimit)}.`;

  const decision =
    recommended === "pause-and-exercise"
      ? "Pause additional borrowing and exercise the protective put to recover the contractual floor value."
      : recommended === "exercise-put"
        ? "Exercise the protective put: the strike is above the simulated market price and proceeds repay the loan first."
        : recommended === "pause-borrowing"
          ? "Pause additional borrowing while the price is under stress."
          : recommended === "renew-or-repay"
            ? "Protection is close to expiry while debt is open: repay or renew protection before the buffer is breached."
            : "No action needed.";

  return { at: new Date().toISOString(), simulatedPrice, referencePrice: ref, declineBps, checks, options, recommended, research, decision };
}
