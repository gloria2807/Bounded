import { decodeEventLog, keccak256, toHex, parseEther, type Hex, type Abi } from "viem";
import {
  BoundedTestUSDAbi,
  MockStockTokenAbi,
  MockStockMarketAbi,
  AgentPolicyRegistryAbi,
  TreasuryVaultAbi,
  OperatingReserveAbi,
  CollateralisedPutAbi,
  ProtectedCreditVaultAbi,
  CreditPoolAbi,
  RevenueSplitterAbi,
  SCENARIO,
  formatUsd,
  formatStock,
  formatBps,
  previewSplit,
  type Deployment,
} from "@bounded/shared";
import { loadDeployment } from "./env";
import { publicClient, signer, hasKey } from "./clients";
import { readSystemState, type SystemState } from "./state";
import { executeWrite, submitExpectingRevert, ExecutionError, type WriteRequest } from "./executor";
import { addEntry, updateEntry, type EntryKind, type JournalEntry, type TxRecord } from "./journal";
import { assess } from "./decision";

export class NotDeployedError extends Error {
  constructor() {
    super("Contracts are not deployed yet. Run `pnpm deploy:sepolia` (see docs/DEPLOYMENT.md).");
    this.name = "NotDeployedError";
  }
}

export function requireDeployment(): Deployment {
  const d = loadDeployment();
  if (!d) throw new NotDeployedError();
  return d;
}

export async function state(): Promise<SystemState> {
  return readSystemState(publicClient(), requireDeployment());
}

const w = (role: WriteRequest["role"], address: `0x${string}`, abi: Abi, functionName: string, args: readonly unknown[] = []): WriteRequest => ({
  role,
  address,
  abi,
  functionName,
  args,
});

interface Step {
  kind: EntryKind;
  title: string;
  research: string;
  decision: string;
  simulated?: boolean;
  data?: Record<string, unknown>;
}

/**
 * Run an action and journal its three stages. The entry is created as "pending" BEFORE any
 * transaction, and only marked "confirmed" after every receipt succeeded and state was re-read.
 */
async function run(step: Step, body: (txs: TxRecord[]) => Promise<{ blockchain: string; data?: Record<string, unknown> }>): Promise<JournalEntry> {
  const entry = addEntry({ ...step, status: "pending" });
  const txs: TxRecord[] = [];
  try {
    const r = await body(txs);
    return updateEntry(entry.id, { status: "confirmed", blockchain: r.blockchain, txs, data: { ...step.data, ...r.data } })!;
  } catch (e) {
    const ex = e instanceof ExecutionError ? e : null;
    if (ex?.tx) txs.push(ex.tx);
    const status = ex?.stage === "simulate" ? "blocked-before-submit" : txs.some((t) => t.status === "reverted") ? "reverted" : "failed";
    const message = e instanceof Error ? e.message : String(e);
    return updateEntry(entry.id, {
      status,
      txs,
      error: message,
      blockchain:
        status === "blocked-before-submit"
          ? `Not submitted: the contract would reject it. ${message}`
          : `Failed: ${message}`,
    })!;
  }
}

// ------------------------------------------------------------------ 2. allocate revenue
/** Verify an x402 settlement onchain (a USD Transfer into RevenueSplitter), then allocate. */
export async function allocateRevenue(settlementTx?: Hex): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const pending = s.balances.splitterPending;
  const split = previewSplit(pending, s.credit.debt, s.revenue.reserveBps, s.revenue.repaymentBps);
  let verified = "No settlement hash supplied; allocating the splitter's full unallocated balance.";
  if (settlementTx) {
    const receipt = await publicClient().getTransactionReceipt({ hash: settlementTx });
    const transfer = receipt.logs
      .filter((l) => l.address.toLowerCase() === d.contracts.USD.toLowerCase())
      .map((l) => {
        try {
          return decodeEventLog({ abi: BoundedTestUSDAbi, data: l.data, topics: l.topics });
        } catch {
          return null;
        }
      })
      .find((ev) => ev?.eventName === "Transfer" && (ev.args as { to: string }).to.toLowerCase() === d.contracts.RevenueSplitter.toLowerCase());
    if (receipt.status !== "success" || !transfer) {
      return addEntry({
        kind: "allocation",
        status: "failed",
        title: "Revenue allocation refused",
        research: `Looked up settlement ${settlementTx} on Base Sepolia.`,
        decision: "Do not allocate: the settlement did not pay the RevenueSplitter.",
        blockchain: "No allocation transaction was sent.",
      });
    }
    verified = `Verified settlement ${settlementTx}: ${formatUsd((transfer.args as { value: bigint }).value)} transferred to RevenueSplitter in block ${receipt.blockNumber}.`;
  }
  const ref: Hex = settlementTx ?? keccak256(toHex(`manual-allocation-${Date.now()}`));
  return run(
    {
      kind: "allocation",
      title: `Allocate ${formatUsd(pending)} of research revenue`,
      research: `${verified} Outstanding debt: ${formatUsd(s.credit.debt)}.`,
      decision: `Ask RevenueSplitter to split it: reserve ${formatUsd(split.toReserve)}, debt repayment ${formatUsd(split.toRepayment)}, treasury ${formatUsd(split.toTreasury)}. The contract computes and moves the money; the agent only triggers it.`,
      data: { paymentRef: ref },
    },
    async (txs) => {
      txs.push(await executeWrite(w("agent", d.contracts.RevenueSplitter, RevenueSplitterAbi, "allocate", [ref])));
      const after = await state();
      return {
        blockchain: `RevenueSplitter allocation #${(after.revenue.allocationCount - 1n).toString()} confirmed. Reserve now ${formatUsd(after.balances.reserveUsd)}, treasury ${formatUsd(after.balances.treasuryUsd)}, debt ${formatUsd(after.credit.debt)}.`,
        data: { split: { reserve: split.toReserve.toString(), repayment: split.toRepayment.toString(), treasury: split.toTreasury.toString() } },
      };
    },
  );
}

// ------------------------------------------------------------------ 4. build treasury
export async function buyStock(reportId?: string): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const qty = SCENARIO.quantity;
  const cost = (qty * s.stock.marketPrice + 10n ** 18n - 1n) / 10n ** 18n;
  return run(
    {
      kind: "stock-purchase",
      title: `Buy ${formatStock(qty)} NVDA-DEMO`,
      research: `Treasury holds ${formatUsd(s.balances.treasuryUsd)}. Test market price ${formatUsd(s.stock.marketPrice)} (testnet mock execution price, not NAV). Per-trade limit ${formatUsd(s.policy.limits.maxStockPurchase)}.${reportId ? ` Research report ${reportId}.` : ""}`,
      decision: `Buy ${formatStock(qty)} tokens for ${formatUsd(cost)} using treasury funds only.`,
      data: { reportId },
    },
    async (txs) => {
      txs.push(await executeWrite(w("agent", d.contracts.TreasuryVault, TreasuryVaultAbi, "buyStock", [qty, cost])));
      const a = await state();
      return {
        blockchain: `${formatStock(qty)} NVDA-DEMO received by TreasuryVault for ${formatUsd(cost)}. Treasury USD now ${formatUsd(a.balances.treasuryUsd)}; stock ${formatStock(a.balances.treasuryStock)}.`,
      };
    },
  );
}

// ------------------------------------------------------------------ 5. protect
/** Moves stock + premium budget into the vault, the writer offers a funded put, the vault buys it. */
export async function protect(): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const qty = SCENARIO.quantity;
  const expiry = s.blockTimestamp + SCENARIO.putDurationSeconds;
  return run(
    {
      kind: "put-purchase",
      title: `Protect ${formatStock(qty)} NVDA-DEMO with a ${formatUsd(SCENARIO.strike)} put`,
      research: `Vault holds ${formatStock(s.balances.vaultStock)} NVDA-DEMO; treasury holds ${formatStock(s.balances.treasuryStock)}. A ${formatUsd(SCENARIO.strike)} strike on ${formatStock(qty)} tokens requires the writer to lock ${formatUsd((qty * SCENARIO.strike) / 10n ** 18n)}. Premium ${formatUsd(SCENARIO.premium)} (limit ${formatUsd(s.policy.limits.maxPutPremium)}).`,
      decision: "Move the stock and premium budget into the ProtectedCreditVault, then buy the fully collateralised put. The vault re-checks the collateral itself before paying.",
    },
    async (txs) => {
      if (s.balances.treasuryStock >= qty && s.balances.vaultStock < qty) {
        txs.push(await executeWrite(w("agent", d.contracts.TreasuryVault, TreasuryVaultAbi, "moveStockToCreditVault", [qty])));
      }
      if (s.balances.vaultUsd < SCENARIO.premium) {
        txs.push(await executeWrite(w("agent", d.contracts.TreasuryVault, TreasuryVaultAbi, "moveUsdToCreditVault", [SCENARIO.premium - s.balances.vaultUsd])));
      }
      // Counterparty step: the demo option writer (a separate test wallet) locks Q x K and offers the put.
      const allowance = (await publicClient().readContract({
        address: d.contracts.USD,
        abi: BoundedTestUSDAbi,
        functionName: "allowance",
        args: [d.roles.writer, d.contracts.CollateralisedPut],
      })) as bigint;
      const obligation = (qty * SCENARIO.strike) / 10n ** 18n;
      if (allowance < obligation) {
        txs.push(await executeWrite(w("writer", d.contracts.USD, BoundedTestUSDAbi, "approve", [d.contracts.CollateralisedPut, obligation * 10n])));
      }
      txs.push(
        await executeWrite(
          w("writer", d.contracts.CollateralisedPut, CollateralisedPutAbi, "writePut", [d.contracts.ProtectedCreditVault, qty, SCENARIO.strike, SCENARIO.premium, expiry]),
        ),
      );
      const mid = await state();
      const putId = mid.protection.putCount;
      txs.push(await executeWrite(w("agent", d.contracts.ProtectedCreditVault, ProtectedCreditVaultAbi, "buyProtection", [putId])));
      const a = await state();
      return {
        blockchain: `Put #${putId} written by ${d.roles.writer} with ${formatUsd(a.protection.activePut?.collateral ?? 0n)} locked, bought by the vault for ${formatUsd(SCENARIO.premium)}. Protected value now ${formatUsd(a.protection.protectedValue)}; credit limit ${formatUsd(a.credit.creditLimit)}.`,
        data: { putId: putId.toString() },
      };
    },
  );
}

// ------------------------------------------------------------------ 6. borrow
export async function attemptOverLimitBorrow(amount = SCENARIO.overLimitRequest): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const maturity = s.blockTimestamp + SCENARIO.loanDurationSeconds;
  const entry = addEntry({
    kind: "rejected",
    status: "pending",
    title: `Attempt to borrow ${formatUsd(amount)} (above the protected limit)`,
    research: `Protected value ${formatUsd(s.protection.protectedValue)} x ${(s.credit.maxLtvBps / 100n).toString()}% LTV = limit ${formatUsd(s.credit.creditLimit)}. Available ${formatUsd(s.credit.availableCredit)}.`,
    decision: `Request ${formatUsd(amount)} anyway, to prove the contract enforces the limit the agent cannot override.`,
  });
  try {
    const { tx, revert } = await submitExpectingRevert(
      w("agent", d.contracts.ProtectedCreditVault, ProtectedCreditVaultAbi, "borrow", [amount, maturity]),
    );
    return updateEntry(entry.id, {
      status: tx.status === "reverted" ? "reverted" : "confirmed",
      txs: [tx],
      blockchain:
        tx.status === "reverted"
          ? `Rejected onchain. ${revert?.explanation ?? "The transaction reverted."}`
          : "Unexpected: the transaction succeeded. Investigate immediately.",
      data: { revert: revert ? { name: revert.name, args: revert.args.map(String) } : null },
    })!;
  } catch (e) {
    return updateEntry(entry.id, { status: "failed", error: e instanceof Error ? e.message : String(e), blockchain: "Could not submit the test transaction." })!;
  }
}

export async function borrow(amount = SCENARIO.borrow): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const maturity = s.credit.debt > 0n && s.credit.maturity > 0n ? s.credit.maturity : s.blockTimestamp + SCENARIO.loanDurationSeconds;
  return run(
    {
      kind: "borrow",
      title: `Borrow ${formatUsd(amount)} working capital`,
      research: `Protected value ${formatUsd(s.protection.protectedValue)} (only stock covered by a valid funded put counts). Limit ${formatUsd(s.credit.creditLimit)} at ${(s.credit.maxLtvBps / 100n).toString()}% LTV. Available ${formatUsd(s.credit.availableCredit)}. Put expires ${new Date(Number(s.protection.protectionExpiry) * 1000).toUTCString()}.`,
      decision: `Borrow ${formatUsd(amount)}, maturing ${new Date(Number(maturity) * 1000).toUTCString()}, at least ${(s.credit.maturityBuffer / 3600n).toString()}h before the put expires.`,
    },
    async (txs) => {
      txs.push(await executeWrite(w("agent", d.contracts.ProtectedCreditVault, ProtectedCreditVaultAbi, "borrow", [amount, maturity])));
      const a = await state();
      return { blockchain: `CreditPool lent ${formatUsd(amount)} to the vault. Debt ${formatUsd(a.credit.debt)}; remaining credit ${formatUsd(a.credit.availableCredit)}.` };
    },
  );
}

// ------------------------------------------------------------------ 7-8. stress + response
export async function recordStressEvent(price: bigint): Promise<JournalEntry> {
  const s = await state();
  const a = assess(s, price);
  return addEntry({
    kind: "stress-event",
    status: "info",
    simulated: true,
    title: `SIMULATED: NVDA-DEMO falls to ${formatUsd(price)} over the weekend`,
    research: a.research,
    decision: a.decision,
    blockchain: "No transaction: market prices are simulated. Settlement below uses real transactions.",
    data: { checks: a.checks, options: a.options, recommended: a.recommended, declineBps: a.declineBps.toString() },
  });
}

export async function pauseBorrowing(reason: string, price?: bigint): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const a = assess(s, price ?? null);
  if (s.policy.borrowingPaused) {
    return addEntry({ kind: "pause", status: "info", title: "Borrowing already paused", research: a.research, decision: "No action needed.", blockchain: "AgentPolicyRegistry.borrowingPaused is already true." });
  }
  return run(
    { kind: "pause", title: "Pause new borrowing", research: a.research, decision: a.decision, simulated: price !== undefined },
    async (txs) => {
      txs.push(await executeWrite(w("agent", d.contracts.AgentPolicyRegistry, AgentPolicyRegistryAbi, "pauseBorrowing", [reason])));
      const after = await state();
      return { blockchain: `AgentPolicyRegistry.borrowingPaused = ${after.policy.borrowingPaused}. Available credit is now ${formatUsd(after.credit.availableCredit)}. Only governance can unpause.` };
    },
  );
}

// ------------------------------------------------------------------ 9. recover
export async function exercisePut(price?: bigint): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const a = assess(s, price ?? null);
  const put = s.protection.activePut;
  return run(
    {
      kind: "exercise",
      title: "Exercise the protective put",
      research: a.research,
      decision: put
        ? `Deliver ${formatStock(put.quantity)} NVDA-DEMO to the writer for ${formatUsd(put.collateral)}. Repay interest, then principal (${formatUsd(s.credit.debt)} owed); surplus to treasury.`
        : "No valid put to exercise.",
      simulated: price !== undefined,
    },
    async (txs) => {
      const before = s;
      txs.push(await executeWrite(w("agent", d.contracts.ProtectedCreditVault, ProtectedCreditVaultAbi, "exercisePut")));
      const after = await state();
      const toWriter = after.balances.writerStock - before.balances.writerStock;
      const repaid = before.credit.debt - after.credit.debt;
      const surplus = after.balances.treasuryUsd - before.balances.treasuryUsd;
      return {
        blockchain: `${formatStock(toWriter)} NVDA-DEMO transferred to the option writer. ${formatUsd(put?.collateral ?? 0n)} returned to the protected vault. ${formatUsd(repaid)} loan repayment confirmed (interest first, then principal). ${formatUsd(surplus)} surplus to treasury. Remaining debt ${formatUsd(after.credit.debt)}.`,
        data: { toWriter: toWriter.toString(), repaid: repaid.toString(), surplus: surplus.toString() },
      };
    },
  );
}

export async function repay(amount: bigint): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  return run(
    {
      kind: "repay",
      title: `Repay ${formatUsd(amount)}`,
      research: `Debt ${formatUsd(s.credit.debt)} (interest ${formatUsd(s.credit.interest)}). Vault holds ${formatUsd(s.balances.vaultUsd)}.`,
      decision: "Repay from vault funds. The pool applies interest first, then principal.",
    },
    async (txs) => {
      txs.push(await executeWrite(w("agent", d.contracts.ProtectedCreditVault, ProtectedCreditVaultAbi, "repay", [amount])));
      const a = await state();
      return { blockchain: `Repaid ${formatUsd(s.credit.debt - a.credit.debt)}. Remaining debt ${formatUsd(a.credit.debt)}.` };
    },
  );
}

// ------------------------------------------------------------------ restriction proofs
export async function attemptReserveInvestment(): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const category = keccak256(toHex("DATA_PROVIDER"));
  const amount = 10_000n;
  const entry = addEntry({
    kind: "rejected",
    status: "pending",
    title: "Attempt to invest the operating reserve",
    research: `Operating reserve holds ${formatUsd(s.balances.reserveUsd)}. It may only pay approved expenses.`,
    decision: `Try to send ${formatUsd(amount)} from the reserve to the stock market contract, to prove the reserve cannot be invested.`,
  });
  try {
    const { tx, revert } = await submitExpectingRevert(
      w("agent", d.contracts.OperatingReserve, OperatingReserveAbi, "payExpense", [category, d.contracts.MockStockMarket, amount, "buy NVDA-DEMO"]),
    );
    return updateEntry(entry.id, {
      status: tx.status === "reverted" ? "reverted" : "confirmed",
      txs: [tx],
      blockchain: tx.status === "reverted" ? `Rejected onchain. ${revert?.explanation ?? "The transaction reverted."}` : "Unexpected success. Investigate.",
    })!;
  } catch (e) {
    return updateEntry(entry.id, { status: "failed", error: e instanceof Error ? e.message : String(e), blockchain: "Could not submit the test transaction." })!;
  }
}

// ------------------------------------------------------------------ reset (governance)
/**
 * Return the testnet environment to the Friday starting point so the demo can be repeated.
 * Uses the OPERATOR (governance) key, never the agent key. History stays on chain.
 */
export async function resetDemo(): Promise<JournalEntry> {
  const d = requireDeployment();
  const c = d.contracts;
  const mock = d.usdMode === "mock-tusd";
  return run(
    {
      kind: "reset",
      title: "Reset to starting state",
      research: "Governance returns the testnet environment to the Friday starting point.",
      decision: "Repay any open debt, unpause borrowing, return stock to the test market, cancel unpurchased offers and restore starting balances from the governance wallet.",
    },
    async (txs) => {
      let s = await state();
      const op = signer("operator").account.address;
      const T = SCENARIO.targets;
      const bal = async (who: `0x${string}`) =>
        (await publicClient().readContract({ address: c.USD, abi: BoundedTestUSDAbi, functionName: "balanceOf", args: [who] })) as bigint;
      const ensureEth = async (to: `0x${string}`, min: bigint, amt: bigint) => {
        const b = await publicClient().getBalance({ address: to });
        if (b < min) {
          const hash = await signer("operator").sendTransaction({ to, value: amt });
          const rc = await publicClient().waitForTransactionReceipt({ hash });
          txs.push({ hash, from: op, to, function: "ETH gas top-up", status: rc.status, blockNumber: rc.blockNumber.toString(), builderCodeAttached: false });
        }
      };
      await ensureEth(d.roles.agent, parseEther("0.0002"), parseEther("0.0005"));
      if (hasKey("writer")) await ensureEth(d.roles.writer, parseEther("0.0001"), parseEther("0.0003"));
      if (hasKey("customer")) await ensureEth(d.roles.customer, parseEther("0.00005"), parseEther("0.0001"));

      // ---- 1. Collect loose test dollars into the operator (governance) wallet.
      const marketUsd = await bal(c.MockStockMarket);
      if (marketUsd > 0n) txs.push(await executeWrite(w("operator", c.MockStockMarket, MockStockMarketAbi, "withdrawUsd", [op, marketUsd])));
      for (const [role, who, keep] of [["writer", d.roles.writer, T.writer], ["customer", d.roles.customer, T.customer]] as const) {
        if (!hasKey(role)) continue;
        const b = await bal(who);
        if (b > keep) txs.push(await executeWrite(w(role, c.USD, BoundedTestUSDAbi, "transfer", [op, b - keep])));
      }

      // ---- 2. Close the position: repay debt, unpause, release protection, return stock.
      const pay = async (to: `0x${string}`, amount: bigint) => {
        const have = await bal(op);
        if (have < amount) {
          if (!mock) throw new Error(`The operator wallet needs ${formatUsd(amount - have)} more test USDC. Claim from https://faucet.circle.com (Base Sepolia) to ${op}, then reset again.`);
          txs.push(await executeWrite(w("operator", c.USD, BoundedTestUSDAbi, "mint", [op, amount - have])));
        }
        void to;
      };
      if (s.credit.debt > 0n) {
        const amt = s.credit.debt + 10_000n;
        await pay(c.CreditPool, amt);
        txs.push(await executeWrite(w("operator", c.USD, BoundedTestUSDAbi, "approve", [c.CreditPool, amt])));
        txs.push(await executeWrite(w("operator", c.CreditPool, CreditPoolAbi, "repay", [c.ProtectedCreditVault, amt])));
      }
      if (s.policy.borrowingPaused) txs.push(await executeWrite(w("operator", c.AgentPolicyRegistry, AgentPolicyRegistryAbi, "unpauseBorrowing")));
      if (s.protection.latestPut?.status === "Offered" && hasKey("writer")) {
        txs.push(await executeWrite(w("writer", c.CollateralisedPut, CollateralisedPutAbi, "cancelOffer", [s.protection.latestPut.id])));
      }
      s = await state();
      // Spend any leftover earmarked revenue so every run starts with a clean earmark; that stock is
      // returned to the market below with the rest of the treasury stock.
      if (s.treasury.revenueToInvest > 0n && (s.treasury.revenueToInvest * 10n ** 18n) / s.stock.marketPrice > 0n) {
        txs.push(await executeWrite(w("agent", c.TreasuryVault, TreasuryVaultAbi, "investRevenue")));
        s = await state();
      }
      if (s.protection.activePutId !== 0n) txs.push(await executeWrite(w("operator", c.ProtectedCreditVault, ProtectedCreditVaultAbi, "releaseProtection")));
      if (s.balances.vaultStock > 0n) txs.push(await executeWrite(w("operator", c.ProtectedCreditVault, ProtectedCreditVaultAbi, "withdrawStock", [c.MockStockMarket, s.balances.vaultStock])));
      if (s.balances.vaultUsd > 0n) txs.push(await executeWrite(w("operator", c.ProtectedCreditVault, ProtectedCreditVaultAbi, "withdrawUsd", [op, s.balances.vaultUsd])));
      if (s.balances.treasuryStock > 0n) txs.push(await executeWrite(w("operator", c.TreasuryVault, TreasuryVaultAbi, "governanceWithdraw", [c.MockStockToken, c.MockStockMarket, s.balances.treasuryStock])));
      if (s.balances.writerStock > 0n && hasKey("writer")) txs.push(await executeWrite(w("writer", c.MockStockToken, MockStockTokenAbi, "transfer", [c.MockStockMarket, s.balances.writerStock])));
      if (s.balances.treasuryUsd > T.treasury) {
        txs.push(await executeWrite(w("operator", c.TreasuryVault, TreasuryVaultAbi, "governanceWithdraw", [c.USD, op, s.balances.treasuryUsd - T.treasury])));
      }
      // Lender (operator) takes back liquidity above the target so it can be recycled.
      const deposit = (await publicClient().readContract({ address: c.CreditPool, abi: CreditPoolAbi, functionName: "deposits", args: [op] })) as bigint;
      s = await state();
      if (s.credit.availableLiquidity > T.poolLiquidity && deposit > 0n) {
        const excess = s.credit.availableLiquidity - T.poolLiquidity;
        const amt = excess < deposit ? excess : deposit;
        if (amt > 0n) txs.push(await executeWrite(w("operator", c.CreditPool, CreditPoolAbi, "withdraw", [amt])));
      }

      // ---- 3. Restore every starting balance from the operator wallet.
      s = await state();
      const shortfalls: [string, `0x${string}` | null, bigint][] = [
        ["treasury", null, s.balances.treasuryUsd < T.treasury ? T.treasury - s.balances.treasuryUsd : 0n],
        ["pool", null, s.credit.availableLiquidity < T.poolLiquidity ? T.poolLiquidity - s.credit.availableLiquidity : 0n],
        ["writer", d.roles.writer, s.balances.writerUsd < T.writer ? T.writer - s.balances.writerUsd : 0n],
        ["customer", d.roles.customer, s.balances.customerUsd < T.customer ? T.customer - s.balances.customerUsd : 0n],
      ];
      const total = shortfalls.reduce((a, [, , n]) => a + n, 0n);
      if (total > 0n) await pay(op, total);
      for (const [what, to, need] of shortfalls) {
        if (need === 0n) continue;
        if (what === "treasury") {
          txs.push(await executeWrite(w("operator", c.USD, BoundedTestUSDAbi, "approve", [c.TreasuryVault, need])));
          txs.push(await executeWrite(w("operator", c.TreasuryVault, TreasuryVaultAbi, "fund", [need, "operator seed capital (reset)"])));
        } else if (what === "pool") {
          txs.push(await executeWrite(w("operator", c.USD, BoundedTestUSDAbi, "approve", [c.CreditPool, need])));
          txs.push(await executeWrite(w("operator", c.CreditPool, CreditPoolAbi, "deposit", [need])));
        } else if (to) {
          txs.push(await executeWrite(w("operator", c.USD, BoundedTestUSDAbi, "transfer", [to, need])));
        }
      }
      const a = await state();
      return {
        blockchain: `Environment reset. Treasury ${formatUsd(a.balances.treasuryUsd)}, vault stock ${formatStock(a.balances.vaultStock)}, debt ${formatUsd(a.credit.debt)}, borrowing ${a.policy.borrowingPaused ? "paused" : "open"}, pool liquidity ${formatUsd(a.credit.availableLiquidity)}, operator spare ${formatUsd(await bal(op))}.`,
      };
    },
  );
}


// ------------------------------------------------------------------ revenue-funded stock purchase
/** Invest exactly the revenue earmarked by the user-set share (TreasuryVault.investBps). */
export async function investRevenue(): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const budget = s.treasury.revenueToInvest;
  const qty = s.stock.marketPrice > 0n ? (budget * 10n ** 18n) / s.stock.marketPrice : 0n;
  return run(
    {
      kind: "revenue-investment",
      title: `Invest ${formatUsd(budget)} of revenue in NVDA-DEMO`,
      research: `Customers have paid ${formatUsd(s.treasury.totalRevenueReceived)} into the treasury. The user-set share is ${formatBps(s.treasury.investBps)}, so ${formatUsd(budget)} is earmarked for stock. Price ${formatUsd(s.stock.marketPrice)}.`,
      decision: `Buy ${formatStock(qty, 6)} NVDA-DEMO with the earmarked revenue only. The contract caps the cost at what customers paid in.`,
    },
    async (txs) => {
      txs.push(await executeWrite(w("agent", d.contracts.TreasuryVault, TreasuryVaultAbi, "investRevenue")));
      const a = await state();
      const acq = a.treasury.acquisitions[a.treasury.acquisitions.length - 1];
      return {
        blockchain: `Revenue-funded purchase: ${formatStock(acq?.stockAmount ?? 0n, 6)} NVDA-DEMO for ${formatUsd(acq?.cost ?? 0n)}. Earmarked revenue left ${formatUsd(a.treasury.revenueToInvest)}.`,
        data: { cost: (acq?.cost ?? 0n).toString(), stockAmount: (acq?.stockAmount ?? 0n).toString() },
      };
    },
  );
}

// ------------------------------------------------------------------ spend borrowed working capital
export const COMPUTE_BILL = SCENARIO.computeBill;

/** Move borrowed dollars to the OperatingReserve and pay an approved compute bill with them. */
export async function spendWorkingCapital(amount = COMPUTE_BILL): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  const vendor = d.roles.computeVendor;
  if (!vendor) throw new Error("This deployment has no compute vendor configured. Redeploy with the current script.");
  const category = keccak256(toHex("COMPUTE"));
  return run(
    {
      kind: "working-capital",
      title: `Pay a ${formatUsd(amount)} compute bill with borrowed funds`,
      research: `Vault cash from the loan ${formatUsd(s.balances.vaultUsd)}; debt ${formatUsd(s.credit.debt)}. The next customer has not paid yet. Agent transfer limit ${formatUsd(s.policy.limits.maxTreasuryTransfer)}.`,
      decision: `Draw ${formatUsd(amount)} of working capital into the operating reserve and pay the compute provider. Collateral stays in the vault.`,
    },
    async (txs) => {
      txs.push(await executeWrite(w("agent", d.contracts.ProtectedCreditVault, ProtectedCreditVaultAbi, "fundOperatingReserve", [amount])));
      txs.push(await executeWrite(w("agent", d.contracts.OperatingReserve, OperatingReserveAbi, "payExpense", [category, vendor, amount, "GPU compute invoice"])));
      const a = await state();
      return {
        blockchain: `${formatUsd(amount)} moved from the vault to the operating reserve and paid to the compute provider. Debt still ${formatUsd(a.credit.debt)}; protected value still ${formatUsd(a.protection.protectedValue)}.`,
        data: { amount: amount.toString(), vendor },
      };
    },
  );
}

// ------------------------------------------------------------------ revenue policy (governance)
/** Governance (the user) sets the revenue split and the share of treasury revenue invested in stock. */
export async function setRevenuePolicy(p: { reserveBps: bigint; repaymentBps: bigint; investBps: bigint }): Promise<JournalEntry> {
  const d = requireDeployment();
  const s = await state();
  return run(
    {
      kind: "governance",
      title: "Update revenue policy",
      research: `Current: reserve ${formatBps(s.revenue.reserveBps)}, repayment ${formatBps(s.revenue.repaymentBps)} while in debt, invest ${formatBps(s.treasury.investBps)} of treasury revenue.`,
      decision: `Set reserve ${formatBps(p.reserveBps)}, repayment ${formatBps(p.repaymentBps)}, invest ${formatBps(p.investBps)}. Signed by governance; the agent cannot change these.`,
    },
    async (txs) => {
      if (p.reserveBps !== s.revenue.reserveBps || p.repaymentBps !== s.revenue.repaymentBps) {
        txs.push(await executeWrite(w("operator", d.contracts.RevenueSplitter, RevenueSplitterAbi, "setSplit", [Number(p.reserveBps), Number(p.repaymentBps)])));
      }
      if (p.investBps !== s.treasury.investBps) {
        txs.push(await executeWrite(w("operator", d.contracts.TreasuryVault, TreasuryVaultAbi, "setInvestBps", [Number(p.investBps)])));
      }
      const a = await state();
      return {
        blockchain: txs.length
          ? `Policy now: reserve ${formatBps(a.revenue.reserveBps)}, repayment ${formatBps(a.revenue.repaymentBps)}, invest ${formatBps(a.treasury.investBps)}.`
          : "No change.",
      };
    },
  );
}
