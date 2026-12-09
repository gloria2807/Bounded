"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, ChevronLeft, ChevronRight } from "lucide-react";
import { formatUsd, formatStock, formatBps, previewSplit, scenarioMath, SCENARIO, STORY, WEEKEND_TICKS } from "@bounded/shared";
import type { JournalEntry } from "@bounded/agent/journal";
import { B, postJson, useSystem, type StatePayload } from "@/lib/client";
import { Card, PageHead, Pill, Kv, Alert, EntryCard, Spinner, SimBadge, TxLink, Metric } from "@/components/ui";
import { NeedsDeployment, AgentAction, PayoffDiagram } from "@/components/domain";
import { PayForReport } from "@/components/PayForReport";

type S = NonNullable<StatePayload["state"]>;

const Q = formatStock(SCENARIO.quantity);
const COPY: Record<string, { title: string; line: string }> = {
  earn: { title: "Earn", line: "A customer pays $0.05 USDC for a research report over x402." },
  allocate: { title: "Allocate", line: "RevenueSplitter splits the payment: reserve first, then treasury." },
  research: { title: "Research", line: "Sourced facts, assumptions and a recommendation. Code checks the budget." },
  invest: { title: "Invest revenue", line: "The user-set share of that revenue buys stock. Only money customers paid in." },
  treasury: { title: "Buy", line: `The agent builds its position: ${Q} NVDA-DEMO with treasury USDC.` },
  protect: { title: "Protect", line: `A put to sell it at ${formatUsd(SCENARIO.strike)}. The writer locks ${formatUsd(STORY.obligation)} USDC first.` },
  borrow: { title: "Borrow", line: `Limit = ${formatUsd(STORY.obligation)} protected × 70% = ${formatUsd(STORY.limit)}. Ask for ${formatUsd(SCENARIO.overLimitRequest)}, then borrow ${formatUsd(SCENARIO.borrow)}.` },
  spend: { title: "Spend", line: `A ${formatUsd(SCENARIO.computeBill)} compute bill is due before the next customer pays. The loan covers it.` },
  repay: { title: "Earn & repay", line: "The next customer pays. While in debt, half of revenue repays the loan." },
  stress: { title: "Shock", line: "Weekend price drop from $180 to $145. Only the price is simulated." },
  response: { title: "Respond", line: "The agent checks its protection and pauses new borrowing." },
  recover: { title: "Recover", line: `Exercise: ${Q} NVDA-DEMO out, ${formatUsd(STORY.obligation)} in, loan repaid.` },
  result: { title: "Result", line: "Every step is a transaction. Try to break the rules." },
};

export default function CyclePage() {
  const { data } = useSystem();
  const [view, setView] = useState<number | null>(null);
  const current = data?.progress.current ?? 1;
  const step = view ?? current;
  const total = data?.progress.steps.length ?? 13;
  const key = data?.progress.steps[step - 1]?.key ?? "earn";
  useEffect(() => {
    if (view !== null && view > current + 1) setView(null);
  }, [current, view]);

  return (
    <>
      <PageHead eyebrow="Run cycle" title="Earn → protect → borrow → recover" right={<ResetButton />} />
      <NeedsDeployment>
        {({ state: s, progress, config }) => (
          <>
            <nav className="b-steps" aria-label="Steps" style={{ gridTemplateColumns: `repeat(${progress.steps.length}, minmax(0, 1fr))` }}>
              {progress.steps.map((st) => (
                <button key={st.n} className="b-step" data-state={st.complete ? "done" : st.n === current ? "current" : "todo"} aria-current={st.n === step ? "step" : undefined} onClick={() => setView(st.n)}>
                  <span className="b-step__bar" />
                  <span className="b-step__label">
                    {st.n}. {COPY[st.key]?.title ?? st.title}
                  </span>
                </button>
              ))}
            </nav>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="r-title">
                  {step}. {COPY[key]?.title}
                  {progress.steps[step - 1]?.complete && <span className="ml-2 align-middle"><Pill tone="green">Done</Pill></span>}
                </h2>
                <p className="r-body m-0 mt-0.5">{COPY[key]?.line}</p>
              </div>
              <div className="flex gap-2">
                <button className="r-btn r-btn--ghost r-btn--xs" disabled={step <= 1} onClick={() => setView(step - 1)} aria-label="Previous step">
                  <ChevronLeft size={14} />
                </button>
                <button className="r-btn r-btn--ghost r-btn--xs" disabled={step >= total} onClick={() => setView(step + 1)} aria-label="Next step">
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
            <StepBody k={key} s={s} run={progress.run} config={config} onNext={() => setView(null)} />
            {progress.steps[step - 1]?.entries?.length ? (
              <Card title="Record" bodyClass="">
                {progress.steps[step - 1]!.entries.slice().reverse().map((e) => (
                  <EntryCard key={e.id} entry={e} />
                ))}
              </Card>
            ) : null}
          </>
        )}
      </NeedsDeployment>
    </>
  );
}

function ResetButton() {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => postJson<{ entry: JournalEntry }>("/api/demo/reset"),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["state"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
    },
  });
  return (
    <div className="grid justify-items-end gap-1">
      <button
        className="r-btn r-btn--ghost r-btn--sm"
        disabled={m.isPending}
        onClick={() => {
          if (confirm("Reset to the starting state? This sends governance transactions on Base Sepolia (30–90 s).")) m.mutate();
        }}
      >
        {m.isPending ? <Spinner /> : <RotateCcw size={14} />} {m.isPending ? "Resetting…" : "Reset"}
      </button>
      {m.data?.entry && m.data.entry.status !== "confirmed" && <span className="r-caption">Reset {m.data.entry.status}: {m.data.entry.error ?? ""}</span>}
      {m.error && <span className="text-[12px] text-[color:var(--signal)]">{(m.error as Error).message}</span>}
    </div>
  );
}

function lastConfirmed(run: JournalEntry[], kind: JournalEntry["kind"]) {
  return [...run].reverse().find((e) => e.kind === kind && (e.status === "confirmed" || e.status === "info"));
}

function StepBody({ k, s, run, config, onNext }: { k: string; s: S; run: JournalEntry[]; config: StatePayload["config"]; onNext: () => void }) {
  const qc = useQueryClient();
  const done = () => {
    qc.invalidateQueries({ queryKey: ["state"] });
    onNext();
  };
  switch (k) {
    case "earn":
      return <PayForReport onReport={() => done()} />;
    case "allocate": {
      const pay = lastConfirmed(run, "x402-payment");
      const tx = pay?.txs[0]?.hash;
      const pending = B(s.balances.splitterPending);
      const split = previewSplit(pending, B(s.credit.debt), B(s.revenue.reserveBps), B(s.revenue.repaymentBps));
      return (
        <div className="b-grid-2">
          <Card title="Split preview">
            <Kv
              rows={[
                ["Unallocated", formatUsd(pending)],
                ["Settlement", tx ? <TxLink key="t" hash={tx} /> : "—"],
                ["Reserve · 20%", formatUsd(split.toReserve)],
                [`Debt repayment · ${B(s.credit.debt) > 0n ? "50%" : "0%"}`, formatUsd(split.toRepayment)],
                ["Treasury · rest", formatUsd(split.toTreasury)],
              ]}
            />
          </Card>
          <Card title="Allocate">
            {pending === 0n ? (
              <Alert tone="warning" title="Nothing to allocate">Complete step 1 first.</Alert>
            ) : (
              <AgentAction action="allocate" label="Verify and allocate" body={tx ? { settlementTx: tx } : {}} onDone={done} />
            )}
          </Card>
        </div>
      );
    }
    case "research":
      return <ResearchStep run={run} onNext={done} live={config.researchMode === "live"} />;
    case "invest":
      return <InvestStep s={s} onDone={done} />;
    case "treasury":
      return (
        <div className="b-grid-2">
          <Card title="Order">
            <Kv
              rows={[
                ["Treasury cash", formatUsd(B(s.balances.treasuryUsd))],
                ["Price", formatUsd(B(s.stock.marketPrice))],
                [`Cost of ${Q}`, formatUsd((SCENARIO.quantity * B(s.stock.marketPrice)) / 10n ** 18n)],
                ["Per-trade limit", formatUsd(B(s.policy.limits.maxStockPurchase))],
              ]}
            />
          </Card>
          <Card title="Buy">
            <AgentAction action="buy-stock" label={`Buy ${Q} NVDA-DEMO`} onDone={done} />
          </Card>
        </div>
      );
    case "protect":
      return (
        <div className="b-grid-2">
          <Card title="Put terms">
            <Kv
              rows={[
                ["Quantity", `${Q} NVDA-DEMO`],
                ["Strike", formatUsd(SCENARIO.strike)],
                ["Writer locks", formatUsd(STORY.obligation)],
                ["Premium", formatUsd(SCENARIO.premium)],
                ["Expiry", "7 days"],
              ]}
            />
          </Card>
          <Card title="Protect">
            <AgentAction action="protect" label="Buy the put" onDone={done} />
          </Card>
        </div>
      );
    case "borrow":
      return (
        <div className="b-grid-2">
          <Card title="Credit limit">
            <Kv
              rows={[
                ["Protected value", formatUsd(B(s.protection.protectedValue))],
                ["× max LTV", "70%"],
                ["Limit", formatUsd(B(s.credit.creditLimit))],
                ["Borrowed", formatUsd(B(s.credit.debt))],
                ["Available", formatUsd(B(s.credit.availableCredit))],
              ]}
            />
          </Card>
          <Card title="Borrow">
            <div className="grid gap-4">
              <AgentAction action="over-limit" label={`Request ${formatUsd(SCENARIO.overLimitRequest)}`} variant="ghost" />
              <AgentAction action="borrow" label={`Borrow ${formatUsd(SCENARIO.borrow)}`} onDone={done} />
            </div>
          </Card>
        </div>
      );
    case "spend":
      return <SpendStep s={s} onDone={done} />;
    case "repay":
      return <RepayStep s={s} run={run} onDone={done} />;
    case "stress":
      return <StressStep onDone={done} />;
    case "response":
      return <ResponseStep s={s} onDone={done} />;
    case "recover":
      return (
        <div className="b-grid-2">
          <Card title="Exercise vs selling" sim action={<SimBadge>Simulated price</SimBadge>}>
            <Kv
              rows={[
                ["Sell at $145", formatUsd(scenarioMath(SCENARIO.saturdayPrice).marketValue)],
                ["Exercise at $160", formatUsd(B(s.protection.activePut?.collateral ?? "0"))],
                ["Debt to repay", formatUsd(B(s.credit.debt))],
                ["Surplus to treasury", formatUsd(B(s.protection.activePut?.collateral ?? "0") > B(s.credit.debt) ? B(s.protection.activePut?.collateral ?? "0") - B(s.credit.debt) : 0n)],
              ]}
            />
          </Card>
          <Card title="Exercise">
            <AgentAction action="exercise" label="Exercise and repay" body={{ price: SCENARIO.saturdayPrice.toString() }} onDone={done} />
          </Card>
        </div>
      );
    default:
      return <FinalStep s={s} run={run} />;
  }
}

function InvestStep({ s, onDone }: { s: S; onDone: () => void }) {
  const budget = B(s.treasury.revenueToInvest);
  const price = B(s.stock.marketPrice);
  return (
    <div className="b-grid-2">
      <Card title="Revenue policy" action={<Link href="/treasury" className="b-link text-[12px]">Change</Link>}>
        <Kv
          rows={[
            ["Revenue into treasury", formatUsd(B(s.treasury.totalRevenueReceived))],
            ["Share invested in stock", formatBps(B(s.treasury.investBps))],
            ["Earmarked, not yet invested", formatUsd(budget)],
            ["Buys at " + formatUsd(price), price > 0n ? `${formatStock((budget * 10n ** 18n) / price, 6)} NVDA-DEMO` : "—"],
          ]}
        />
      </Card>
      <Card title="Invest">
        {budget === 0n ? (
          <Alert tone="warning" title="No earmarked revenue yet. Complete steps 1–2." />
        ) : (
          <AgentAction action="invest" label={`Invest ${formatUsd(budget)}`} onDone={onDone} />
        )}
      </Card>
    </div>
  );
}

function SpendStep({ s, onDone }: { s: S; onDone: () => void }) {
  return (
    <div className="b-grid-2">
      <Card title="Before">
        <Kv
          rows={[
            ["Loan cash in vault", formatUsd(B(s.balances.vaultUsd))],
            ["Debt", formatUsd(B(s.credit.debt))],
            ["Operating reserve", formatUsd(B(s.balances.reserveUsd))],
            ["Compute bill", formatUsd(SCENARIO.computeBill)],
            ["Agent transfer limit", formatUsd(B(s.policy.limits.maxTreasuryTransfer))],
          ]}
        />
      </Card>
      <Card title="Pay compute">
        <AgentAction action="spend" label={`Pay ${formatUsd(SCENARIO.computeBill)} compute bill`} onDone={onDone} disabled={B(s.credit.debt) === 0n} />
      </Card>
    </div>
  );
}

function RepayStep({ s, run, onDone }: { s: S; run: JournalEntry[]; onDone: () => void }) {
  const borrowAt = run.findIndex((e) => e.kind === "borrow" && e.status === "confirmed");
  const after = borrowAt < 0 ? [] : run.slice(borrowAt + 1);
  const pay = [...after].reverse().find((e) => e.kind === "x402-payment" && e.status === "confirmed");
  const tx = pay?.txs[0]?.hash;
  const pending = B(s.balances.splitterPending);
  const split = previewSplit(pending > 0n ? pending : 50_000n, B(s.credit.debt), B(s.revenue.reserveBps), B(s.revenue.repaymentBps));
  return (
    <div className="b-grid-2">
      <PayForReport onReport={() => undefined} />
      <Card title="Allocate with debt open">
        <Kv
          rows={[
            ["Debt", formatUsd(B(s.credit.debt))],
            [pending > 0n ? "Unallocated" : "Per $0.05 payment", formatUsd(pending > 0n ? pending : 50_000n)],
            ["Reserve · 20%", formatUsd(split.toReserve)],
            ["Loan repayment · 50%", formatUsd(split.toRepayment)],
            ["Treasury · rest", formatUsd(split.toTreasury)],
          ]}
        />
        <div className="mt-3">
          {pending === 0n ? (
            <p className="r-caption m-0">Buy a report first.</p>
          ) : (
            <AgentAction action="allocate" label="Allocate and repay" body={tx ? { settlementTx: tx } : {}} onDone={onDone} />
          )}
        </div>
      </Card>
    </div>
  );
}

function ResearchStep({ run, onNext, live }: { run: JournalEntry[]; onNext: () => void; live: boolean }) {
  const r = lastConfirmed(run, "research");
  const reportId = (r?.data as { reportId?: string } | undefined)?.reportId;
  const q = useQuery({ queryKey: ["report", reportId], enabled: Boolean(reportId), queryFn: async () => (await fetch(`/api/research/reports/${reportId}`)).json() });
  const rep = q.data?.report;
  return (
    <div className="b-grid-2">
      <Card title="Report" action={<Pill tone={live ? "green" : "amber"}>{live ? "Live" : "Fixture"}</Pill>}>
        {!rep ? (
          <p className="r-body m-0">The paid report from step 1 appears here.</p>
        ) : (
          <div className="grid gap-2">
            <p className="r-body m-0">{rep.summary}</p>
            <p className="r-caption m-0">
              {rep.facts.length} facts · {rep.sources.length} sources · confidence {rep.confidence}
            </p>
            <p className="r-body m-0">
              <strong>{rep.recommendation.action}</strong> — {rep.recommendation.rationale}
            </p>
            <Link href="/research" className="b-link text-[13px]">
              Full report
            </Link>
          </div>
        )}
      </Card>
      <Card title="Agent research">
        {r ? <Alert tone="success" title="Recorded" /> : <AgentAction action="research" label="Run research" variant="ghost" onDone={onNext} />}
      </Card>
    </div>
  );
}

function StressStep({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(-1);
  const playing = i >= 0 && i < WEEKEND_TICKS.length - 1;
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setI((x) => x + 1), 900);
    return () => clearTimeout(t);
  }, [i, playing]);
  const tick = i >= 0 ? WEEKEND_TICKS[i] : null;
  const finished = i === WEEKEND_TICKS.length - 1;
  return (
    <div className="b-grid-2">
      <Card title="Weekend" sim action={<SimBadge />}>
        <div className="grid gap-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <p className="r-figure" style={{ color: "var(--sim)" }}>{tick ? formatUsd(tick.price) : formatUsd(SCENARIO.fridayPrice)}</p>
            <Pill tone={tick?.marketStatus === "closed" ? "amber" : "green"}>Market {tick?.marketStatus ?? "open"}</Pill>
            <span className="r-caption">{tick?.label ?? "Fri close"}</span>
          </div>
          <div className="flex items-end gap-2" style={{ height: 90 }} aria-hidden>
            {WEEKEND_TICKS.map((t, k) => (
              <div key={t.label} className="flex-1 rounded-t" style={{ height: `${Number(t.price - 120_000_000n) / 700_000}px`, background: k <= i ? "var(--sim)" : "var(--paper-3)", opacity: k <= i ? 1 : 0.6 }} />
            ))}
          </div>
          <div>
            <button className="r-btn r-btn--ghost r-btn--sm" onClick={() => setI(0)} disabled={playing}>
              {finished ? "Replay" : "Play weekend"}
            </button>
          </div>
        </div>
      </Card>
      <Card title="Send to agent">
        <AgentAction action="stress" label="Send $145 to the agent" body={{ price: SCENARIO.saturdayPrice.toString() }} disabled={!finished} onDone={onDone} />
      </Card>
    </div>
  );
}

function ResponseStep({ s, onDone }: { s: S; onDone: () => void }) {
  const q = useQuery({ queryKey: ["assess", SCENARIO.saturdayPrice.toString(), s.blockNumber], queryFn: async () => (await fetch(`/api/assess?price=${SCENARIO.saturdayPrice}`)).json() });
  const a = q.data as { checks?: { label: string; ok: boolean; detail: string }[] } | undefined;
  return (
    <div className="b-grid-2">
      <Card title="Checks">
        {!a?.checks ? (
          <Spinner />
        ) : (
          <ul className="m-0 grid gap-2 p-0" style={{ listStyle: "none" }}>
            {a.checks.map((c) => (
              <li key={c.label} className="flex gap-2 text-[13px]">
                <span className={`r-dot mt-2 ${c.ok ? "r-dot--ok" : "r-dot--error"}`} />
                <span>
                  <strong className="font-medium text-[color:var(--ink)]">{c.label}</strong> <span className="text-[color:var(--mute)]">· {c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Pause borrowing">
        <dl className="r-metrics mb-4" style={{ gridTemplateColumns: "repeat(2, minmax(0,1fr))" }}>
          <Metric label="Protected value" value={formatUsd(B(s.protection.protectedValue))} sub="Unchanged" />
          <Metric label="Credit limit" value={formatUsd(B(s.credit.creditLimit))} sub="Unchanged" />
        </dl>
        <PayoffDiagram quantity={SCENARIO.quantity} strike={SCENARIO.strike} premium={SCENARIO.premium} markers={[{ price: SCENARIO.saturdayPrice, label: "$145", sim: true }]} />
        <div className="mt-3">
          <AgentAction action="pause" label="Pause borrowing" body={{ price: SCENARIO.saturdayPrice.toString() }} onDone={onDone} />
        </div>
      </Card>
    </div>
  );
}

function FinalStep({ s, run }: { s: S; run: JournalEntry[] }) {
  const txs = useMemo(() => run.flatMap((e) => e.txs.map((t) => ({ ...t, title: e.title }))), [run]);
  const ex = lastConfirmed(run, "exercise");
  const exData = (ex?.data ?? {}) as { toWriter?: string; repaid?: string; surplus?: string };
  const rows: [ReactNode, ReactNode][] = [
    ["Revenue", formatUsd(B(s.revenue.totalAllocated) + B(s.balances.splitterPending))],
    ["Revenue invested in stock", formatUsd(B(s.treasury.totalRevenueInvested))],
    ["Revenue repaid to lender", formatUsd(B(s.revenue.totalToRepayment))],
    ["Expenses paid from reserve", formatUsd(B(s.reserve.totalSpent))],
    ["Reserve", formatUsd(B(s.balances.reserveUsd))],
    ["Treasury", formatUsd(B(s.balances.treasuryUsd))],
    ["Tokens to writer", exData.toWriter ? formatStock(B(exData.toWriter)) : "—"],
    ["Exercise proceeds", ex ? formatUsd(STORY.obligation) : "—"],
    ["Loan repaid", exData.repaid ? formatUsd(B(exData.repaid)) : "—"],
    ["Surplus kept", exData.surplus ? formatUsd(B(exData.surplus)) : "—"],
    ["Remaining debt", formatUsd(B(s.credit.debt))],
  ];
  return (
    <div className="grid gap-4">
      <div className="b-grid-2">
        <Card title="Result">
          <Kv rows={rows} />
        </Card>
        <Card title="Break the rules" sub="Both are rejected onchain">
          <div className="grid gap-4">
            <AgentAction action="reserve-test" label="Invest the operating reserve" variant="ghost" />
            <AgentAction action="over-limit" label={`Borrow ${formatUsd(SCENARIO.overLimitRequest)}`} variant="ghost" />
          </div>
        </Card>
      </div>
      <Card title="Transactions" bodyClass="r-table-wrap">
        <table className="r-table">
          <thead>
            <tr>
              <th>Step</th>
              <th>Call</th>
              <th>Result</th>
              <th>Tx</th>
            </tr>
          </thead>
          <tbody>
            {txs.map((t) => (
              <tr key={t.hash}>
                <td>{t.title}</td>
                <td className="r-mono">{t.function}</td>
                <td>{t.status === "success" ? <Pill tone="green">confirmed</Pill> : t.status === "reverted" ? <Pill tone="red">rejected</Pill> : <Pill tone="amber">pending</Pill>}</td>
                <td>
                  <TxLink hash={t.hash} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
