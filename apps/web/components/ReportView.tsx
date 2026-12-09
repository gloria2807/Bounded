"use client";

import { ArrowUpRight } from "lucide-react";
import { formatUsd, formatStock } from "@bounded/shared";
import type { ResearchReport } from "@bounded/agent/research";
import type { PaymentInfo } from "@bounded/agent/service";
import { Card, Pill, TxLink, Alert, Kv, Addr } from "./ui";

export function ReportView({ report: r, payment }: { report: ResearchReport; payment: PaymentInfo | null }) {
  const src = (id: number) => r.sources.find((s) => s.id === id);
  return (
    <div className="grid gap-4">
      {r.mode === "fixture" && (
        <Alert tone="warning" title="Fixture report — not live research" />
      )}
      <Card
        title={`${r.subject}`}
        sub={`${new Date(r.generatedAt).toLocaleString()} · ${r.mode === "live" ? r.model : "fixture"}`}
        action={
          <div className="flex flex-wrap gap-2">
            <Pill tone={r.confidence === "high" ? "green" : r.confidence === "medium" ? "amber" : undefined}>Confidence: {r.confidence}</Pill>
            <Pill tone={r.recommendation.action === "reject" ? "red" : "green"}>{r.recommendation.action}</Pill>
          </div>
        }
      >
        <p className="r-body m-0">{r.summary}</p>
      </Card>

      <div className="b-grid-2">
        <Card title="Facts">
          {r.facts.length === 0 ? (
            <p className="r-caption">No sourced facts.</p>
          ) : (
            <ul className="m-0 grid gap-3 p-0" style={{ listStyle: "none" }}>
              {r.facts.map((f, i) => (
                <li key={i} className="text-[13px] leading-6 text-[color:var(--ink-2)]">
                  {f.statement}{" "}
                  {f.sourceIds.map((id) => (
                    <a key={id} href={src(id)?.url} target="_blank" rel="noreferrer" className="b-link r-mono ml-1">
                      [{id}]
                    </a>
                  ))}
                  {f.sourceIds.length === 0 && <span className="r-caption ml-1">(onchain)</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recommendation" sub="Constraints checked by code">
          <p className="r-body m-0">{r.recommendation.rationale}</p>
          <div className="mt-3">
            <Kv
              rows={[
                ["Allocation", `${formatStock(BigInt(r.recommendation.stockQuantity))} NVDA-DEMO`],
                ["Estimated cost", formatUsd(BigInt(r.recommendation.estimatedCost))],
                ...r.recommendation.constraints.map((c) => [c.check, <span key={c.check} style={{ color: c.passed ? "var(--brand-deep)" : "var(--signal)" }}>{c.passed ? "Pass" : "Fail"}</span>] as [string, React.ReactNode]),
              ]}
            />
          </div>
          {r.recommendation.rejectedReason && (
            <div className="mt-3">
              <Alert tone="error" title="Investment rejected">{r.recommendation.rejectedReason}</Alert>
            </div>
          )}
        </Card>
      </div>

      <div className="b-grid-2">
        <Card title="Assumptions & opinions">
          <p className="r-label mb-2">Assumptions</p>
          <ul className="m-0 grid gap-1.5 pl-4 text-[13px] text-[color:var(--ink-3)]">{r.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
          <p className="r-label mb-2 mt-4">Opinions</p>
          <ul className="m-0 grid gap-1.5 pl-4 text-[13px] text-[color:var(--ink-3)]">{r.opinions.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </Card>
        <Card title="Risks & gaps">
          <ul className="m-0 grid gap-2 p-0" style={{ listStyle: "none" }}>
            {r.risks.map((x, i) => (
              <li key={i} className="flex gap-2 text-[13px] text-[color:var(--ink-3)]">
                <Pill tone={x.severity === "high" ? "red" : x.severity === "medium" ? "amber" : undefined}>{x.severity}</Pill>
                <span>{x.risk}</span>
              </li>
            ))}
          </ul>
          <p className="r-label mb-2 mt-4">Missing</p>
          <ul className="m-0 grid gap-1.5 pl-4 text-[13px] text-[color:var(--ink-3)]">{r.missingInformation.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </Card>
      </div>

      <Card title="Sources" bodyClass="r-table-wrap">
        <table className="r-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Source</th>
              <th>Origin</th>
              <th>Page age</th>
              <th>Retrieved</th>
            </tr>
          </thead>
          <tbody>
            {r.sources.map((s) => (
              <tr key={s.id}>
                <td className="r-mono">{s.id}</td>
                <td>
                  <a href={s.url} target="_blank" rel="noreferrer" className="b-link inline-flex items-center gap-1">
                    {s.title}
                    <ArrowUpRight size={12} />
                  </a>
                  {(s.stale || r.staleSources.includes(s.id)) && <span className="ml-2"><Pill tone="amber">stale</Pill></span>}
                </td>
                <td className="r-caption">{s.origin}</td>
                <td className="r-caption">{s.pageAge ?? "unknown"}</td>
                <td className="r-caption">{new Date(s.retrievedAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {r.referenceListing && (
        <Card title="Official listing" sub="Base Tokenized Stocks API · reference only">
          <Kv
            rows={[
              ["Contract", <Addr key="a" address={r.referenceListing.contractAddress} />],
              ["Symbol", r.referenceListing.symbol ?? "—"],
              ["NAV reference", r.referenceListing.navPrice !== null ? `${r.referenceListing.navPrice}` : "Not provided"],
              ["NAV status", <Pill key="n" tone={r.referenceListing.navStatus === "fresh" ? "green" : "amber"}>{r.referenceListing.navStatus}</Pill>],
              ["Multiplier", r.referenceListing.multiplier ?? "—"],
            ]}
          />
        </Card>
      )}

      {payment && (
        <Card title="Payment">
          <Kv
            rows={[
              ["Amount", formatUsd(BigInt(payment.amount))],
              ["Network", payment.network],
              ["Token", <Addr key="t" address={payment.asset} />],
              ["Recipient", <Addr key="r" address={payment.payTo} />],
              ["Payer", <Addr key="p" address={payment.payer} />],
              ["Settlement", payment.settlementTx ? <TxLink key="s" hash={payment.settlementTx} /> : "—"],
            ]}
          />
        </Card>
      )}
      <p className="r-caption">{r.disclaimer}</p>
    </div>
  );
}
