"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import type { StockAsset } from "@bounded/shared";
import { Card, PageHead, Pill, Alert, Empty, Skeleton, Addr, Spinner } from "@/components/ui";
import { NavPill } from "@/components/NavPill";

interface UniversePayload {
  source: string;
  fetchedAt: string | null;
  pages: number;
  skipped: number;
  assets: StockAsset[];
  error: string | null;
  capabilities: Record<string, boolean>;
  disclaimers: { eligibility: string; nav: string };
}

export default function StocksPage() {
  const q = useQuery<UniversePayload>({ queryKey: ["stocks"], queryFn: async () => (await fetch("/api/stocks")).json(), staleTime: 60_000 });
  const refresh = useQuery<UniversePayload>({ queryKey: ["stocks-refresh"], queryFn: async () => (await fetch("/api/stocks?refresh=1")).json(), enabled: false });
  const d = refresh.data ?? q.data;
  return (
    <>
      <PageHead
        eyebrow="Reference"
        title="Tokenized stocks"
        sub="Coinbase-issued stocks on Base, from the Tokenized Stocks API. Read-only."
        right={
          <button className="r-btn r-btn--ghost r-btn--sm" onClick={() => refresh.refetch()} disabled={refresh.isFetching}>
            {refresh.isFetching ? <Spinner /> : <RefreshCw size={14} />} Refresh
          </button>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Pill tone="ink">Official</Pill>
        <Pill>Reference only · no trading</Pill>
        <Pill tone="amber">NVDA-DEMO is a separate testnet mock</Pill>
      </div>
      {q.isLoading && <Card><Skeleton lines={6} /></Card>}
      {d?.error && (
        <Alert tone="error" title="Could not reach the Tokenized Stocks API">
          {d.error}
        </Alert>
      )}
      {d && !d.error && (
        <Card title={`${d.assets.length} assets`} sub={`Fetched ${d.fetchedAt ? new Date(d.fetchedAt).toLocaleString() : "—"} · ${d.pages} page(s)${d.skipped ? ` · ${d.skipped} records skipped (no valid address)` : ""}`} bodyClass="r-table-wrap">
          {d.assets.length === 0 ? (
            <Empty title="The API returned no assets" />
          ) : (
            <table className="r-table">
              <thead>
                <tr>
                  <th>Asset</th>
                  <th>Contract</th>
                  <th>Chain</th>
                  <th className="r-num">Multiplier</th>
                  <th className="r-num">NAV reference</th>
                  <th>Last update</th>
                  <th>Freshness</th>
                  <th>Paused</th>
                </tr>
              </thead>
              <tbody>
                {d.assets.map((a) => (
                  <tr key={a.contractAddress}>
                    <td>
                      <Link href={`/stocks/${a.contractAddress}`} className="b-link">
                        {a.symbol ?? "(no symbol)"}
                      </Link>
                      <span className="r-caption block">{a.name ?? "Name not provided"}</span>
                    </td>
                    <td>
                      <Addr address={a.contractAddress} />
                    </td>
                    <td>{a.chain}</td>
                    <td className="r-num">{a.multiplier ?? "—"}</td>
                    <td className="r-num">{a.nav.price !== null ? a.nav.price.toLocaleString(undefined, { maximumFractionDigits: 4 }) : "—"}</td>
                    <td className="r-caption whitespace-nowrap">{a.nav.updatedAt ? new Date(a.nav.updatedAt).toLocaleString() : "—"}</td>
                    <td>
                      <NavPill status={a.nav.status} />
                    </td>
                    <td>{a.pausedFeatures.length ? <Pill tone="red">{a.pausedFeatures.length} paused</Pill> : <span className="r-caption">none reported</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
      {d && <p className="r-caption">NAV is a reference value, not an execution price. {d.disclaimers.eligibility}</p>}
    </>
  );
}
