/**
 * Run the whole financial loop headlessly against the deployed contracts, printing the
 * researched / decided / enforced record and BaseScan links for every step. Use it to rehearse
 * before recording, or as a backup if the UI is unavailable.
 *
 *   pnpm demo:run              (x402 step uses a running server at APP_URL if reachable)
 *   pnpm demo:run --no-reset   continue from the current state
 */
import {
  resetDemo,
  allocateRevenue,
  produceReport,
  storeReport,
  journalResearch,
  buyStock,
  protect,
  attemptOverLimitBorrow,
  borrow,
  recordStressEvent,
  pauseBorrowing,
  exercisePut,
  attemptReserveInvestment,
  investRevenue,
  spendWorkingCapital,
  getEnv,
  state,
  type JournalEntry,
} from "@bounded/agent";
import { SCENARIO, formatUsd, formatStock } from "@bounded/shared";
import type { Hex } from "viem";

const print = (n: number, e: JournalEntry) => {
  console.log(`\n[${n}] ${e.title} — ${e.status.toUpperCase()}`);
  if (e.research) console.log(`  researched: ${e.research}`);
  if (e.decision) console.log(`  decided:    ${e.decision}`);
  if (e.blockchain) console.log(`  enforced:   ${e.blockchain}`);
  for (const t of e.txs) console.log(`    ${t.status.padEnd(8)} ${t.function.padEnd(24)} https://sepolia.basescan.org/tx/${t.hash}`);
};

if (!process.argv.includes("--no-reset")) print(0, await resetDemo());

/** Buy one report through the running server's real x402 endpoint. */
async function earn(label: string): Promise<Hex | undefined> {
  try {
    const r = await fetch(`${getEnv().APP_URL}/api/demo/pay`, { method: "POST" });
    const j = (await r.json()) as { ok: boolean; settlement?: { transaction: Hex }; error?: string };
    if (j.ok && j.settlement) {
      console.log(`\n[${label}] x402 payment settled: https://sepolia.basescan.org/tx/${j.settlement.transaction}`);
      return j.settlement.transaction;
    }
    console.log(`\n[${label}] x402 payment did not settle: ${j.error}`);
  } catch {
    console.log(`\n[${label}] Skipped x402 payment: no server at ${getEnv().APP_URL} (run pnpm dev in another terminal).`);
  }
  return undefined;
}

const fatal = (e: JournalEntry) => ["failed", "blocked-before-submit"].includes(e.status);

// 1-2. EARN + ALLOCATE (no debt yet: reserve, then treasury; the user-set share is earmarked for stock)
const tx1 = await earn("1");
if ((await state()).balances.splitterPending > 0n) print(2, await allocateRevenue(tx1));
else console.log("\n[2] Nothing to allocate.");

// 3. RESEARCH
try {
  const report = await produceReport("NVDA-DEMO");
  storeReport({ report, payment: null, status: "unpaid-internal" });
  print(3, journalResearch(report, null));
} catch (e) {
  console.log(`\n[3] Research unavailable: ${(e as Error).message}`);
}

// 4. INVEST REVENUE (only what customers paid in, times the user-set share)
if ((await state()).treasury.revenueToInvest > 0n) print(4, await investRevenue());
else console.log("\n[4] No earmarked revenue to invest.");

const steps: [string, () => Promise<JournalEntry>, boolean][] = [
  ["5", () => buyStock(), true],
  ["6", () => protect(), true],
  ["7", () => attemptOverLimitBorrow(), false],
  ["7", () => borrow(), true],
  ["8", () => spendWorkingCapital(), true],
];
for (const [n, fn, required] of steps) {
  const e = await fn();
  print(Number(n), e);
  if (required && fatal(e)) {
    console.error("\nStopping: a required step failed. Fix the issue above and rerun.");
    process.exit(1);
  }
}

// 9. EARN & REPAY (debt is open: half of the new revenue repays the loan)
const tx2 = await earn("9");
if ((await state()).balances.splitterPending > 0n) print(9, await allocateRevenue(tx2));

const tail: [number, () => Promise<JournalEntry>][] = [
  [10, () => recordStressEvent(SCENARIO.saturdayPrice)],
  [11, () => pauseBorrowing("Simulated weekend decline 180 -> 145", SCENARIO.saturdayPrice)],
  [12, () => exercisePut(SCENARIO.saturdayPrice)],
  [13, () => attemptReserveInvestment()],
];
for (const [n, fn] of tail) print(n, await fn());

const s = await state();
console.log(
  `\nFINAL: revenue ${formatUsd(s.revenue.totalAllocated)} · to reserve ${formatUsd(s.revenue.totalToReserve)} · repaid from revenue ${formatUsd(s.revenue.totalToRepayment)} · revenue into stock ${formatUsd(s.treasury.totalRevenueInvested)} · expenses paid ${formatUsd(s.reserve.totalSpent)} · treasury ${formatUsd(s.balances.treasuryUsd)} · debt ${formatUsd(s.credit.debt)}`,
);
