"use client";

import Link from "next/link";
import { formatUsd, formatStock, stockValue, formatBps } from "@bounded/shared";
import { B, useActivity } from "@/lib/client";
import { Card, PageHead, Pill, EntryCard, Empty, Kv, Metric } from "@/components/ui";
import { NeedsDeployment, fmtDate, hoursUntil } from "@/components/domain";
import { AddressChip, HealthBar, TokenCell, UsdAmount, StockAmount } from "@/components/web3";

export default function OverviewPage() {
  const { data: act } = useActivity();
  return (
    <>
      <PageHead
        eyebrow="Agent account"
        title="Protected working capital"
        sub="Earns in USDC, invests, protects and borrows within limits it cannot change."
        right={
          <Link className="r-btn r-btn--sm" href="/cycle">
            Run the cycle
          </Link>
        }
      />
      <NeedsDeployment>
        {({ state: s, deployment: d }) => {
          const c = d!.contracts;
          const px = B(s.stock.marketPrice);
          const sym = s.usdSymbol;
          const stockTotal = B(s.balances.treasuryStock) + B(s.balances.vaultStock);
          const net =
            B(s.balances.treasuryUsd) + B(s.balances.vaultUsd) + B(s.balances.reserveUsd) + B(s.balances.splitterPending) + stockValue(stockTotal, px) - B(s.credit.debt);
          const rows: { token: "USDC" | "NVDA-DEMO"; where: string; contract: string; amount: bigint; value: bigint; note?: string }[] = [
            { token: "USDC", where: "Treasury", contract: c.TreasuryVault, amount: B(s.balances.treasuryUsd), value: B(s.balances.treasuryUsd), note: `${formatUsd(B(s.treasury.revenueToInvest))} earmarked for stock` },
            { token: "NVDA-DEMO", where: "Treasury", contract: c.TreasuryVault, amount: B(s.balances.treasuryStock), value: stockValue(B(s.balances.treasuryStock), px) },
            { token: "NVDA-DEMO", where: "Protected vault", contract: c.ProtectedCreditVault, amount: B(s.balances.vaultStock), value: stockValue(B(s.balances.vaultStock), px), note: "collateral" },
            { token: "USDC", where: "Protected vault", contract: c.ProtectedCreditVault, amount: B(s.balances.vaultUsd), value: B(s.balances.vaultUsd), note: "borrowed cash" },
            { token: "USDC", where: "Operating reserve", contract: c.OperatingReserve, amount: B(s.balances.reserveUsd), value: B(s.balances.reserveUsd), note: "expenses only" },
            { token: "USDC", where: "Revenue splitter", contract: c.RevenueSplitter, amount: B(s.balances.splitterPending), value: B(s.balances.splitterPending), note: "unallocated" },
          ];
          const gross = rows.reduce((a, r) => a + r.value, 0n);
          return (
            <>
              <section className="r-card">
                <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="grid gap-1">
                    <p className="r-label">Net value</p>
                    <p className="r-figure">{formatUsd(net)}</p>
                    <span className="r-caption">Assets at the {formatUsd(px)} test price, minus debt</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AddressChip address={d!.roles.agent} label="Agent" />
                    <Pill tone={s.policy.borrowingPaused ? "amber" : "green"}>{s.policy.borrowingPaused ? "Risk-off" : "Active"}</Pill>
                  </div>
                </div>
                <dl className="r-metrics" style={{ borderRadius: 0, boxShadow: "inset 0 1px 0 var(--line)" }}>
                  <Metric label="Protected value" value={formatUsd(B(s.protection.protectedValue))} />
                  <Metric label="Debt" value={formatUsd(B(s.credit.debt))} />
                  <Metric label="Available credit" value={formatUsd(B(s.credit.availableCredit))} sub={s.policy.borrowingPaused ? "Paused" : undefined} />
                  <Metric label="Revenue → stock" value={formatUsd(B(s.treasury.totalRevenueInvested))} sub={`${formatBps(B(s.treasury.investBps))} of treasury revenue`} />
                </dl>
              </section>

              <Card title="Positions" sub={`${sym} and NVDA-DEMO held by the agent's contracts`} bodyClass="r-table-wrap">
                <table className="r-table">
                  <thead>
                    <tr>
                      <th>Asset</th>
                      <th>Held in</th>
                      <th className="r-num">Balance</th>
                      <th className="r-num">Value</th>
                      <th>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={`${r.token}-${r.where}`}>
                        <td>
                          <TokenCell symbol={r.token === "USDC" ? sym : r.token} name={r.token === "USDC" ? (sym === "USDC" ? "USD Coin · Circle" : "Bounded Test USD") : "Testnet mock stock"} />
                        </td>
                        <td>
                          <div className="grid gap-1">
                            <span className="text-[13px]">{r.where}</span>
                            <AddressChip address={r.contract} />
                          </div>
                        </td>
                        <td className="r-num">{r.token === "USDC" ? <UsdAmount value={r.amount} symbol={sym === "USDC" ? "USDC" : "tUSD"} /> : <StockAmount value={r.amount} />}</td>
                        <td className="r-num">
                          <span className="w3-amt">{formatUsd(r.value)}</span>
                          {r.note && <span className="r-caption block">{r.note}</span>}
                        </td>
                        <td>
                          <span className="w3-depth">
                            <span style={{ width: `${gross > 0n ? Number((r.value * 100n) / gross) : 0}%` }} />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>

              <div className="b-grid-3">
                <Card title="Latest decisions" bodyClass="" action={<Link href="/activity" className="b-link text-[12px]">All activity</Link>}>
                  {act?.journal?.length ? act.journal.slice(0, 3).map((e) => <EntryCard key={e.id} entry={e} />) : <Empty title="No activity yet" />}
                </Card>
                <Card title="Credit position" action={<Link href="/credit" className="b-link text-[12px]">Manage</Link>}>
                  <div className="grid gap-4">
                    <HealthBar debt={B(s.credit.debt)} limit={B(s.credit.creditLimit)} protectedValue={B(s.protection.protectedValue)} />
                    <Kv
                      rows={[
                        ["Collateral", <StockAmount key="c" value={B(s.balances.vaultStock)} />],
                        ["Put", s.protection.activePut ? <Pill key="p" tone={s.protection.activePut.validForVault ? "green" : "red"}>#{s.protection.activePut.id} {s.protection.activePut.status}</Pill> : <Pill key="n">None</Pill>],
                        ["Put expiry", s.protection.activePut ? `${fmtDate(s.protection.activePut.expiry)} · ${hoursUntil(s.protection.activePut.expiry, s.blockTimestamp)}` : "—"],
                        ["Loan due", B(s.credit.debt) > 0n ? `${fmtDate(s.credit.maturity)} · ${hoursUntil(s.credit.maturity, s.blockTimestamp)}` : "—"],
                        ["Stock held", `${formatStock(stockTotal, 6)} NVDA-DEMO`],
                      ]}
                    />
                  </div>
                </Card>
              </div>
            </>
          );
        }}
      </NeedsDeployment>
    </>
  );
}
