"use client";

import type { ReactNode } from "react";
import { CheckCircle2, CircleDashed, AlertTriangle } from "lucide-react";
import { formatUnits, CONTRACT_NAMES, CONTRACT_DESCRIPTIONS } from "@bounded/shared";
import { B, useSystem } from "@/lib/client";
import { Card, PageHead, Addr, Pill, Kv } from "@/components/ui";

function Row({ ok, warn, title, children }: { ok: boolean; warn?: boolean; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 border-b border-[color:var(--line-soft)] py-3 last:border-b-0">
      {ok ? <CheckCircle2 size={18} color="var(--brand)" className="shrink-0" /> : warn ? <AlertTriangle size={18} color="var(--amber)" className="shrink-0" /> : <CircleDashed size={18} color="var(--faint)" className="shrink-0" />}
      <div className="min-w-0">
        <p className="m-0 text-[14px] font-medium text-[color:var(--ink)]">{title}</p>
        <div className="r-body mt-0.5">{children}</div>
      </div>
    </li>
  );
}

const eth = (v?: string) => (v ? `${formatUnits(B(v), 18).slice(0, 7)} ETH` : "—");

export default function SetupPage() {
  const { data } = useSystem();
  const k = data?.config.keys;
  const s = data?.state;
  return (
    <>
      <PageHead
        eyebrow="Status"
        title="Status"
        sub="Configuration and contracts. Setup steps: docs/SETUP.md."
      />
      <div className="b-grid-2">
        <Card title="Checklist">
          <ul className="m-0 p-0" style={{ listStyle: "none" }}>
            <Row ok={Boolean(k?.operator && k.agent && k.writer && k.customer)} title="Wallets">
              {k?.operator ? "Operator, agent, writer, customer" : "Run pnpm setup:wallets"}
            </Row>
            <Row ok={Boolean(s && B(s.balances.operatorEth) > 0n)} warn={Boolean(k?.operator && !s)} title="Operator gas">
              {k?.operator ? <><Addr address={k.operator} />{s ? ` · ${eth(s.balances.operatorEth)}` : ""}</> : "—"}
            </Row>
            <Row ok={Boolean(data?.deployed)} title="Contracts">
              {data?.deployed ? `Block ${data.deployment?.deployedAtBlock}` : "Run pnpm deploy:sepolia"}
            </Row>
            <Row ok={Boolean(s && B(s.balances.agentEth) > 0n && B(s.balances.writerEth) > 0n)} title="Agent & writer gas">
              {s ? `${eth(s.balances.agentEth)} · ${eth(s.balances.writerEth)}` : "—"}
            </Row>
            <Row ok={Boolean(data?.config.builderCode)} warn={!data?.config.builderCode} title="Builder Code">
              {data?.config.builderCode ? <span className="r-mono">{data.config.builderCode}</span> : "Not set"}
            </Row>
            <Row ok={data?.config.researchMode === "live"} warn={data?.config.researchMode !== "live"} title="Research">
              {data?.config.researchMode === "live" ? data.config.model : "Fixture mode"}
            </Row>
          </ul>
        </Card>
        <Card title="Roles">
          <Kv
            rows={[
              ["Governance", <Addr key="o" address={k?.operator} />],
              ["Agent", <Addr key="a" address={k?.agent} />],
              ["Option writer", <Addr key="w" address={k?.writer} />],
              ["Customer", <Addr key="c" address={k?.customer} />],
            ]}
          />
          <p className="r-caption mt-3">RPC: <span className="r-mono">{data?.config.rpc}</span> · Facilitator: <span className="r-mono">{data?.config.facilitator}</span></p>
        </Card>
      </div>
      <Card title="Contracts" bodyClass="r-table-wrap">
        <table className="r-table">
          <thead>
            <tr>
              <th>Contract</th>
              <th>Role</th>
              <th>Address</th>
            </tr>
          </thead>
          <tbody>
            {CONTRACT_NAMES.map((n) => (
              <tr key={n}>
                <td className="font-medium">{n === "USD" ? (data?.deployment?.usdMode === "mock-tusd" ? "BoundedTestUSD (tUSD)" : "USDC") : n}</td>
                <td className="text-[12px] text-[color:var(--graphite)]">{CONTRACT_DESCRIPTIONS[n]}</td>
                <td>{data?.deployment ? <Addr address={data.deployment.contracts[n]} /> : <Pill>pending</Pill>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
