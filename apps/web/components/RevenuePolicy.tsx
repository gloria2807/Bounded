"use client";

import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { formatBps, formatUsd, previewSplit } from "@bounded/shared";
import type { JournalEntry } from "@bounded/agent/journal";
import { B, postJson, type StatePayload } from "@/lib/client";
import { Card, Kv, Alert, Spinner, EntryCard } from "./ui";

type S = NonNullable<StatePayload["state"]>;

function Pct({ label, value, onChange, min, max, hint }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; hint: string }) {
  return (
    <label className="grid gap-1">
      <span className="flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-[color:var(--ink)]">{label}</span>
        <span className="r-mono">{value}%</span>
      </span>
      <input type="range" min={min} max={max} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      <span className="r-caption">{hint}</span>
    </label>
  );
}

/** The user (governance) sets how revenue is split and how much of it goes into stock. Enforced onchain. */
export function RevenuePolicyCard({ s, canEdit }: { s: S; canEdit: boolean }) {
  const qc = useQueryClient();
  const [reserve, setReserve] = useState(Number(B(s.revenue.reserveBps) / 100n));
  const [repay, setRepay] = useState(Number(B(s.revenue.repaymentBps) / 100n));
  const [invest, setInvest] = useState(Number(B(s.treasury.investBps) / 100n));
  useEffect(() => {
    setReserve(Number(B(s.revenue.reserveBps) / 100n));
    setRepay(Number(B(s.revenue.repaymentBps) / 100n));
    setInvest(Number(B(s.treasury.investBps) / 100n));
  }, [s.revenue.reserveBps, s.revenue.repaymentBps, s.treasury.investBps]);

  const m = useMutation({
    mutationFn: () => postJson<{ entry: JournalEntry }>("/api/governance/policy", { reserveBps: reserve * 100, repaymentBps: repay * 100, investBps: invest * 100 }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["state"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
    },
  });
  const changed =
    reserve * 100 !== Number(B(s.revenue.reserveBps)) || repay * 100 !== Number(B(s.revenue.repaymentBps)) || invest * 100 !== Number(B(s.treasury.investBps));
  const over = reserve + repay > 100;

  // Worked example for a $0.05 payment, with and without debt (integer math).
  const noDebt = previewSplit(50_000n, 0n, BigInt(reserve * 100), BigInt(repay * 100));
  const withDebt = previewSplit(50_000n, 1n << 60n, BigInt(reserve * 100), BigInt(repay * 100));
  const inv = (x: bigint) => (x * BigInt(invest * 100)) / 10_000n;

  return (
    <Card title="Revenue policy" sub="Set by you (governance). The agent cannot change it.">
      <div className="grid gap-5 md:grid-cols-2">
        <div className="grid gap-4">
          <Pct label="Operating reserve" value={reserve} onChange={setReserve} min={10} max={50} hint="Paid first. Expenses only, never invested." />
          <Pct label="Loan repayment (while in debt)" value={repay} onChange={setRepay} min={0} max={70} hint="Capped at the debt. 0% when there is no loan." />
          <Pct label="Invest in stock" value={invest} onChange={setInvest} min={0} max={100} hint="Share of what reaches the treasury, earmarked for stock." />
          {canEdit ? (
            <div>
              <button className="r-btn r-btn--sm" disabled={!changed || over || m.isPending} onClick={() => m.mutate()}>
                {m.isPending && <Spinner />} {m.isPending ? "Confirming…" : "Save policy onchain"}
              </button>
            </div>
          ) : (
            <p className="r-caption m-0">Governance actions are disabled on this server.</p>
          )}
          {over && <Alert tone="error" title="Reserve + repayment cannot exceed 100%." />}
          {m.error && <Alert tone="error" title="Not saved">{(m.error as Error).message}</Alert>}
        </div>
        <div>
          <p className="r-label mb-2">Per $0.05 payment</p>
          <Kv
            rows={[
              ["Reserve", formatUsd(noDebt.toReserve)],
              ["No loan: treasury", `${formatUsd(noDebt.toTreasury)} · ${formatUsd(inv(noDebt.toTreasury))} into stock`],
              ["In debt: repayment", formatUsd(withDebt.toRepayment)],
              ["In debt: treasury", `${formatUsd(withDebt.toTreasury)} · ${formatUsd(inv(withDebt.toTreasury))} into stock`],
              ["Onchain now", `${formatBps(B(s.revenue.reserveBps))} / ${formatBps(B(s.revenue.repaymentBps))} / ${formatBps(B(s.treasury.investBps))}`],
            ]}
          />
        </div>
      </div>
      {m.data?.entry && (
        <div className="r-card mt-4">
          <EntryCard entry={m.data.entry} />
        </div>
      )}
    </Card>
  );
}
