"use client";

import type { ReactNode } from "react";
import { Loader2, FlaskConical, Info } from "lucide-react";
import { AddressChip, TxChip } from "./web3";
import type { JournalEntry } from "@bounded/agent/journal";

export function Card({
  title,
  sub,
  action,
  children,
  sim,
  className = "",
  bodyClass = "r-card__body",
}: {
  title?: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  sim?: boolean;
  className?: string;
  bodyClass?: string;
}) {
  return (
    <section className={`r-card ${sim ? "r-card--sim" : ""} ${className}`}>
      {(title || action) && (
        <header className="r-card__head">
          <div className="min-w-0">
            {title && <h2 className="r-card__title">{title}</h2>}
            {sub && <p className="r-card__sub">{sub}</p>}
          </div>
          {action}
        </header>
      )}
      {children !== undefined && <div className={bodyClass}>{children}</div>}
    </section>
  );
}

export function PageHead({ eyebrow, title, sub, right }: { eyebrow: string; title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="r-label">{eyebrow}</p>
        <h1 className="r-page-title mt-1">{title}</h1>
        {sub && <p className="r-body mt-1 max-w-3xl">{sub}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function Metric({ label, value, sub, tone, meter }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "signal" | "sim"; meter?: number }) {
  return (
    <div className="r-metric">
      <dt>{label}</dt>
      <dd style={tone === "signal" ? { color: "var(--signal)" } : tone === "sim" ? { color: "var(--sim)" } : undefined}>{value}</dd>
      {meter !== undefined && (
        <span className="r-meter" aria-hidden>
          <span style={{ width: `${Math.max(0, Math.min(100, meter))}%` }} />
        </span>
      )}
      {sub && <span className="r-metric__sub">{sub}</span>}
    </div>
  );
}

export function Pill({ tone, children, dot = true }: { tone?: "green" | "amber" | "red" | "ink" | "sim"; children: ReactNode; dot?: boolean }) {
  return (
    <span className={`r-pill ${tone ? `r-pill--${tone}` : ""}`}>
      {dot && <span className="r-pill__dot" />}
      {children}
    </span>
  );
}

/** Every piece of simulated data carries this marker. */
export function SimBadge({ children = "Simulated market data" }: { children?: ReactNode }) {
  return (
    <span className="r-pill r-pill--sim">
      <FlaskConical size={12} aria-hidden />
      {children}
    </span>
  );
}

export function TxLink({ hash, status }: { hash: string; label?: string; status?: "success" | "reverted" | "pending" }) {
  return <TxChip hash={hash} status={status} />;
}

export function Addr({ address, label }: { address?: string | null; label?: string }) {
  return <AddressChip address={address} label={label} />;
}

export function Alert({ tone = "info", title, children, action }: { tone?: "info" | "error" | "warning" | "success" | "sim"; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`r-alert ${tone !== "info" ? `r-alert--${tone}` : ""}`} role={tone === "error" ? "alert" : "status"}>
      <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="r-alert__title">{title}</p>
        {children && <div className="r-alert__text">{children}</div>}
        {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="r-empty">
      <p className="r-empty__title">{title}</p>
      {children && <p className="r-empty__text">{children}</p>}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Spinner({ size = 14 }: { size?: number }) {
  return <Loader2 size={size} className="r-spinner" aria-hidden />;
}

export function Kv({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="r-kv">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const STATUS: Record<JournalEntry["status"], { tone: "green" | "amber" | "red" | "ink" | undefined; label: string }> = {
  pending: { tone: "amber", label: "Pending confirmation" },
  confirmed: { tone: "green", label: "Confirmed onchain" },
  reverted: { tone: "red", label: "Rejected onchain" },
  failed: { tone: "red", label: "Failed" },
  "blocked-before-submit": { tone: "red", label: "Rejected by contract (not sent)" },
  info: { tone: undefined, label: "Recorded" },
};

export function StatusPill({ status }: { status: JournalEntry["status"] }) {
  const s = STATUS[status];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

/** The three-stage decision record: researched / decided / enforced. */
export function Stages({ entry }: { entry: Pick<JournalEntry, "research" | "decision" | "blockchain" | "txs" | "status" | "simulated"> }) {
  return (
    <div className="b-stages">
      <div className="b-stage">
        <p className="r-label mb-1">Researched</p>
        <p className="m-0 text-[color:var(--ink-3)]">{entry.research ?? "—"}</p>
        {entry.simulated && (
          <div className="mt-2">
            <SimBadge />
          </div>
        )}
      </div>
      <div className="b-stage">
        <p className="r-label mb-1">Decided</p>
        <p className="m-0 text-[color:var(--ink-3)]">{entry.decision ?? "—"}</p>
      </div>
      <div className="b-stage b-stage--chain">
        <p className="r-label mb-1">Enforced onchain</p>
        <p className="m-0 text-[color:var(--ink-3)]">{entry.status === "pending" ? "Waiting for confirmation…" : entry.blockchain ?? "—"}</p>
        {entry.txs.length > 0 && (
          <ul className="mt-2 grid gap-1 p-0" style={{ listStyle: "none" }}>
            {entry.txs.map((t) => (
              <li key={t.hash} className="flex flex-wrap items-center gap-2 text-[12px]">
                <TxLink hash={t.hash} status={t.status} />
                <span className="r-mono text-[color:var(--mute)]">{t.function}()</span>
                {t.status === "reverted" && <span className="text-[color:var(--signal)]">reverted</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function EntryCard({ entry }: { entry: JournalEntry }) {
  return (
    <article className="grid gap-3 border-b border-[color:var(--line-soft)] px-4 py-4 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="m-0 text-[14px] font-semibold text-[color:var(--ink)]">{entry.title}</h3>
          {entry.simulated && <SimBadge />}
        </div>
        <div className="flex items-center gap-2">
          <StatusPill status={entry.status} />
          <time className="r-caption">{new Date(entry.at).toLocaleString()}</time>
        </div>
      </div>
      <Stages entry={entry} />
      {entry.error && entry.status !== "reverted" && <p className="m-0 text-[12px] text-[color:var(--signal)]">{entry.error}</p>}
    </article>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="grid gap-2 p-4">
      {Array.from({ length: lines }).map((_, i) => (
        <span key={i} className="r-skeleton" style={{ width: `${90 - i * 15}%` }} />
      ))}
    </div>
  );
}
