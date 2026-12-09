"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { ArrowUpRight } from "lucide-react";
import { formatUnits, ELIGIBILITY_DISCLAIMER, type StockAsset } from "@bounded/shared";
import { Card, PageHead, Pill, Alert, Kv, Addr, Skeleton } from "@/components/ui";
import { NavPill } from "@/components/NavPill";

interface Detail {
  asset: StockAsset | null;
  apiError: string | null;
  prospectusUrl: string | null;
  onchain: {
    name: string | null;
    symbol: string | null;
    decimals: number | null;
    rawBalance: string | null;
    totalSupply: string | null;
    multiplier: string | null;
    shareEquivalent: string | null;
    shareEquivalentSource: string;
    errors: string[];
  } | null;
  onchainChain: string;
  holder: string | null;
  onchainError: string | null;
}

export default function StockDetail({ params }: { params: Promise<{ address: string }> }) {
  const { address } = use(params);
  const { address: wallet } = useAccount();
  const [holder, setHolder] = useState<string>("");
  const h = holder || wallet || "";
  const q = useQuery<Detail>({ queryKey: ["stock", address, h], queryFn: async () => (await fetch(`/api/stocks/${address}${h ? `?holder=${h}` : ""}`)).json() });
  const a = q.data?.asset;
  const oc = q.data?.onchain;
  const dec = oc?.decimals ?? a?.decimals ?? 18;
  return (
    <>
      <PageHead
        eyebrow="Official tokenized stock · read-only"
        title={a ? `${a.symbol ?? "Unknown symbol"} — ${a.name ?? "Name not provided"}` : "Asset"}
        sub="API metadata from the Base Tokenized Stocks API; multiplier and balances read directly from the B20 contract on Base mainnet."
        right={<Link href="/stocks" className="r-btn r-btn--ghost r-btn--sm">All assets</Link>}
      />
      {q.isLoading && <Card><Skeleton lines={6} /></Card>}
      {q.data?.apiError && <Alert tone="error" title="Tokenized Stocks API unavailable">{q.data.apiError}</Alert>}
      {q.data && !a && !q.data.apiError && <Alert tone="warning" title="Not in the official list">This address is not in the API response. Assets are identified by contract address, not ticker.</Alert>}
      {a && (
        <div className="b-grid-2">
          <Card title="API record" action={<Pill tone="ink">Official Coinbase-issued</Pill>}>
            <Kv
              rows={[
                ["Name", a.name ?? "—"],
                ["Symbol", a.symbol ?? "—"],
                ["Contract address", <Addr key="c" address={a.contractAddress} />],
                ["Chain", "Base (mainnet)"],
                ["Decimals", a.decimals ?? "—"],
                ["ISIN", a.isin ?? "—"],
                ["Multiplier (API)", a.multiplier ?? "—"],
                ["Normalized supply (token units)", a.totalSupply?.toLocaleString() ?? "—"],
                ["NAV reference", a.nav.price !== null ? a.nav.price.toLocaleString(undefined, { maximumFractionDigits: 6 }) : "Not provided"],
                ["NAV last update", a.nav.updatedAt ? new Date(a.nav.updatedAt).toLocaleString() : "—"],
                ["Staleness", <span key="s" className="inline-flex items-center gap-2"><NavPill status={a.nav.status} /> {a.nav.ageSeconds !== null ? `${Math.round(a.nav.ageSeconds / 3600)}h old (max ${Math.round(a.nav.maxAgeSeconds / 3600)}h)` : ""}</span>],
                ["Paused features", a.pausedFeatures.length ? a.pausedFeatures.map((f) => `flag ${f}`).join(", ") : "None reported"],
                ["First mint", a.firstMintDate ? new Date(a.firstMintDate).toLocaleDateString() : "—"],
              ]}
            />
            {a.missingFields.length > 0 && <p className="r-caption mt-2">Fields not returned by the API: {a.missingFields.join(", ")}</p>}
            {q.data?.prospectusUrl && (
              <a href={q.data.prospectusUrl} target="_blank" rel="noreferrer" className="b-link mt-3 inline-flex items-center gap-1 text-[13px]">
                Prospectus (PDF via the API) <ArrowUpRight size={12} />
              </a>
            )}
          </Card>
          <Card title="Onchain B20 read" sub={q.data?.onchainChain}>
            <div className="mb-3 grid gap-1">
              <label className="r-caption" htmlFor="holder">Wallet to read (defaults to your connected wallet)</label>
              <input id="holder" className="rounded-[var(--radius-md)] px-3 py-2 text-[13px]" style={{ boxShadow: "inset 0 0 0 1px var(--line-strong)" }} placeholder="0x…" value={holder} onChange={(e) => setHolder(e.target.value.trim())} />
            </div>
            {q.data?.onchainError ? (
              <Alert tone="warning" title="Onchain read failed">{q.data.onchainError}</Alert>
            ) : oc ? (
              <Kv
                rows={[
                  ["multiplier() / uiMultiplier()", oc.multiplier ? `${formatUnits(BigInt(oc.multiplier), 18)}×` : "unavailable"],
                  ["totalSupply() raw", oc.totalSupply ? formatUnits(BigInt(oc.totalSupply), dec) : "unavailable"],
                  ["Holder", q.data?.holder ? <Addr key="h" address={q.data.holder} /> : "none (connect a wallet or paste an address)"],
                  ["balanceOf() raw", oc.rawBalance ? formatUnits(BigInt(oc.rawBalance), dec) : "—"],
                  ["Share-equivalent (balanceOfUI)", oc.shareEquivalent ? formatUnits(BigInt(oc.shareEquivalent), dec) : "—"],
                  ["Source of share figure", oc.shareEquivalentSource],
                ]}
              />
            ) : null}
            {oc?.errors.length ? <p className="r-caption mt-2">Not available on this contract: {oc.errors.join(", ")}</p> : null}
            <p className="r-caption mt-3">Balances never come from the API. A balance is not a cost basis or P&amp;L.</p>
          </Card>
        </div>
      )}
      <Alert tone="warning" title="Eligibility and transfer restrictions">{ELIGIBILITY_DISCLAIMER} Bounded uses only the NVDA-DEMO testnet mock for execution.</Alert>
    </>
  );
}
