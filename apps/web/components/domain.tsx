"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { formatUsd, formatStock, SCENARIO } from "@bounded/shared";
import type { JournalEntry } from "@bounded/agent/journal";
import { B, useAgentAction, useSystem, type StatePayload } from "@/lib/client";
import { Alert, Card, EntryCard, Spinner, Empty, SimBadge } from "./ui";
import { useToasts, TokenIcon } from "./web3";

/** Shown wherever the page needs deployed contracts. Never invents addresses or balances. */
export function NeedsDeployment({ children }: { children: (p: StatePayload & { state: NonNullable<StatePayload["state"]> }) => ReactNode }) {
  const { data, isLoading, error } = useSystem();
  if (isLoading) return <Card><Empty title="Reading Base Sepolia…" /></Card>;
  if (error) return <Alert tone="error" title="Could not load state">{(error as Error).message}</Alert>;
  if (!data?.deployed)
    return (
      <Card>
        <Empty
          title="Contracts are not deployed yet"
          action={
            <Link className="r-btn r-btn--sm" href="/setup">
              Status
            </Link>
          }
        >
          Run pnpm deploy:sepolia.
        </Empty>
      </Card>
    );
  if (!data.state)
    return (
      <Alert tone="error" title="Could not read the contracts">
        {data.error ?? "The RPC did not answer."}
      </Alert>
    );
  return <>{children(data as StatePayload & { state: NonNullable<StatePayload["state"]> })}</>;
}

/** Button that runs one agent action and shows its three-stage result. */
export function AgentAction({
  action,
  label,
  body,
  variant = "primary",
  disabled,
  onDone,
}: {
  action: string;
  label: string;
  body?: Record<string, string>;
  variant?: "primary" | "ghost" | "danger";
  disabled?: boolean;
  onDone?: (e: JournalEntry) => void;
}) {
  const m = useAgentAction(action);
  const toasts = useToasts();
  const runIt = () => {
    const id = toasts.push({ title: label, state: "pending" });
    m.mutate(body ?? {}, {
      onSuccess: (d) => {
        const e = d.entry;
        const last = e.txs[e.txs.length - 1];
        const ok = e.status === "confirmed" || e.status === "info";
        const rejected = e.status === "reverted";
        toasts.update(id, {
          state: ok || rejected ? (rejected ? "error" : "success") : "error",
          hash: last?.hash,
          detail: rejected ? "Rejected onchain, as the rules require" : ok ? `${e.txs.length || "No"} transaction${e.txs.length === 1 ? "" : "s"} confirmed` : e.error ?? "Failed",
        });
        onDone?.(e);
      },
      onError: (err) => toasts.update(id, { state: "error", detail: (err as Error).message }),
    });
  };
  return (
    <div className="grid gap-3">
      <div>
        <button
          className={`r-btn r-btn--sm ${variant === "ghost" ? "r-btn--ghost" : variant === "danger" ? "r-btn--danger" : ""}`}
          disabled={disabled || m.isPending}
          onClick={runIt}
        >
          {m.isPending && <Spinner />}
          {m.isPending ? "Confirming onchain…" : label}
        </button>
      </div>
      {m.error && <Alert tone="error" title="Action failed">{(m.error as Error).message}</Alert>}
      {m.data?.entry && (
        <div className="r-card">
          <EntryCard entry={m.data.entry} />
        </div>
      )}
    </div>
  );
}

/** Payoff of 10 NVDA-DEMO with and without the $160 put, at expiry. Presentation only. */
export function PayoffDiagram({ quantity, strike, premium, markers }: { quantity: bigint; strike: bigint; premium: bigint; markers: { price: bigint; label: string; sim?: boolean }[] }) {
  const W = 640;
  const H = 260;
  const pad = { l: 56, r: 16, t: 16, b: 36 };
  const minP = 100;
  const maxP = 220;
  const q = Number(quantity / 10n ** 15n) / 1000; // display only
  const k = Number(strike) / 1e6;
  const prem = Number(premium) / 1e6;
  const maxV = maxP * q;
  const x = (p: number) => pad.l + ((p - minP) / (maxP - minP)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / maxV) * (H - pad.t - pad.b);
  const pts = (f: (p: number) => number) =>
    Array.from({ length: 61 }, (_, i) => minP + (i * (maxP - minP)) / 60)
      .map((p) => `${x(p).toFixed(1)},${y(f(p)).toFixed(1)}`)
      .join(" ");
  const ticks = [100, 120, 140, 160, 180, 200, 220];
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Payoff diagram: protected position never falls below the strike value">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={W - pad.r} y1={y(maxV * f)} y2={y(maxV * f)} stroke="var(--line)" />
            <text x={pad.l - 8} y={y(maxV * f) + 4} textAnchor="end" fontSize="10" fill="var(--mute)" fontFamily="var(--font-mono)">
              ${Math.round(maxV * f).toLocaleString()}
            </text>
          </g>
        ))}
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 14} textAnchor="middle" fontSize="10" fill="var(--mute)" fontFamily="var(--font-mono)">
            ${t}
          </text>
        ))}
        <rect x={x(minP)} y={y(k * q)} width={x(k) - x(minP)} height={H - pad.b - y(k * q)} fill="var(--brand-soft)" opacity="0.55" />
        <polyline points={pts((p) => p * q)} fill="none" stroke="var(--faint)" strokeWidth="2" strokeDasharray="5 4" />
        <polyline points={pts((p) => Math.max(p, k) * q - prem)} fill="none" stroke="var(--brand)" strokeWidth="2.5" />
        <line x1={x(k)} x2={x(k)} y1={pad.t} y2={H - pad.b} stroke="var(--brand-deep)" strokeDasharray="2 3" />
        <text x={x(k) + 4} y={pad.t + 10} fontSize="10.5" fill="var(--brand-deep)">
          strike ${k}
        </text>
        {markers.map((m) => {
          const p = Number(m.price) / 1e6;
          return (
            <g key={m.label}>
              <circle cx={x(p)} cy={y(Math.max(p, k) * q - prem)} r="4.5" fill={m.sim ? "var(--sim)" : "var(--ink)"} />
              <text x={x(p)} y={y(Math.max(p, k) * q - prem) - 10} textAnchor="middle" fontSize="10.5" fill={m.sim ? "var(--sim)" : "var(--ink)"}>
                {m.label}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-[12px] text-[color:var(--graphite)]">
        <span className="inline-flex items-center gap-2">
          <span style={{ width: 18, height: 2, background: "var(--brand)", display: "inline-block" }} /> With put
        </span>
        <span className="inline-flex items-center gap-2">
          <span style={{ width: 18, borderTop: "2px dashed var(--faint)", display: "inline-block" }} /> Without
        </span>
        <span className="inline-flex items-center gap-2">
          <span style={{ width: 12, height: 10, background: "var(--brand-soft)", display: "inline-block" }} /> Loss absorbed
        </span>
        {markers.some((m) => m.sim) && <SimBadge>Simulated prices</SimBadge>}
      </figcaption>
    </figure>
  );
}

/** Where the money is: revenue -> splitter -> reserve / treasury / pool -> protected vault -> credit. */
export function MoneyFlow({ s }: { s: NonNullable<StatePayload["state"]> }) {
  const nodes = [
    { label: "Revenue earned", value: formatUsd(B(s.revenue.totalAllocated) + B(s.balances.splitterPending)), sub: `${formatUsd(B(s.balances.splitterPending))} unallocated`, contract: "RevenueSplitter" },
    { label: "Operating reserve", value: formatUsd(B(s.balances.reserveUsd)), sub: "Expenses only", contract: "OperatingReserve" },
    { label: "Treasury", value: formatUsd(B(s.balances.treasuryUsd)), sub: `${formatStock(B(s.balances.treasuryStock))} NVDA-DEMO`, contract: "TreasuryVault" },
    { label: "Protected vault", value: `${formatStock(B(s.balances.vaultStock))} NVDA-DEMO`, sub: `Protected value ${formatUsd(B(s.protection.protectedValue))}`, contract: "ProtectedCreditVault" },
    { label: "Credit drawn", value: formatUsd(B(s.credit.debt)), sub: `Available ${formatUsd(B(s.credit.availableCredit))}`, contract: "CreditPool" },
  ];
  return (
    <div className="b-flow">
      {nodes.map((n) => (
        <div key={n.label} className="b-flow__node">
          <p className="r-label">{n.contract}</p>
          <p className="m-0 mt-1 text-[12px] text-[color:var(--mute)]">{n.label}</p>
          <p className="r-figure mt-1 text-[19px]">{n.value}</p>
          <p className="r-caption mt-1">{n.sub}</p>
        </div>
      ))}
    </div>
  );
}

export const fmtDate = (unix: string | bigint | undefined) => {
  const n = B(unix);
  return n > 0n ? new Date(Number(n) * 1000).toLocaleString() : "—";
};

export const hoursUntil = (unix: string | bigint, now: string | bigint) => {
  const d = B(unix) - B(now);
  if (d <= 0n) return "expired";
  const h = d / 3600n;
  return h >= 48n ? `${h / 24n}d ${h % 24n}h` : `${h}h ${(d % 3600n) / 60n}m`;
};

export const scenarioQty = SCENARIO.quantity;
