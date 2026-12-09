"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ResearchReport } from "@bounded/agent/research";
import type { StoredReport } from "@bounded/agent/service";
import { useSystem } from "@/lib/client";
import { Card, PageHead, Pill, Empty, Alert, Skeleton } from "@/components/ui";
import { PayForReport } from "@/components/PayForReport";
import { ReportView } from "@/components/ReportView";
import { AgentAction } from "@/components/domain";

export default function ResearchPage() {
  const { data: sys } = useSystem();
  const reports = useQuery<{ reports: StoredReport[] }>({ queryKey: ["reports"], queryFn: async () => (await fetch("/api/research/reports")).json() });
  const [selected, setSelected] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ report: ResearchReport; tx: string | null } | null>(null);
  const list = reports.data?.reports ?? [];
  const current = selected ? list.find((r) => r.report.id === selected) : fresh ? list.find((r) => r.report.id === fresh.report.id) ?? { report: fresh.report, payment: null, status: "paid" as const } : list[0];

  return (
    <>
      <PageHead
        eyebrow="Revenue"
        title="Research"
        sub="Sourced reports, paid per request with x402."
        right={<Pill tone={sys?.config.researchMode === "live" ? "green" : "amber"}>{sys?.config.researchMode === "live" ? `Live · ${sys.config.model}` : "Fixture mode"}</Pill>}
      />
      {sys?.config.researchMode === "fixture" && <Alert tone="warning" title="Fixture mode: no research API key configured" />}
      <div className="b-grid-3">
        <PayForReport onReport={(report, tx) => { setFresh({ report, tx }); setSelected(report.id); reports.refetch(); }} />
        <Card title="Internal research" sub="Unpaid, for the agent itself">
          <AgentAction action="research" label="Run research" variant="ghost" onDone={() => reports.refetch()} />
        </Card>
      </div>
      <Card title="Reports" bodyClass="">
        {reports.isLoading ? (
          <Skeleton lines={2} />
        ) : list.length === 0 ? (
          <Empty title="No reports yet" />
        ) : (
          <div className="flex flex-wrap gap-2 p-4">
            {list.map((r) => (
              <button key={r.report.id} className={`r-btn r-btn--xs ${current?.report.id === r.report.id ? "" : "r-btn--ghost"}`} onClick={() => setSelected(r.report.id)}>
                {new Date(r.report.generatedAt).toLocaleTimeString()} · {r.status === "paid" ? "paid" : "internal"} · {r.report.mode}
              </button>
            ))}
          </div>
        )}
      </Card>
      {current && <ReportView report={current.report} payment={current.payment} />}
    </>
  );
}
