"use client";

import Link from "next/link";
import { formatUsd, formatStock, formatUnits, stockValue, SCENARIO } from "@bounded/shared";
import { B } from "@/lib/client";
import { Card, Metric, PageHead, Pill, Kv, Addr, Empty, Alert } from "@/components/ui";
import { UsdAmount, StockAmount, TokenCell } from "@/components/web3";
import { RevenuePolicyCard } from "@/components/RevenuePolicy";
import { NeedsDeployment, AgentAction, fmtDate } from "@/components/domain";

export default function TreasuryPage() {
  return (
    <>
      <PageHead
        eyebrow="Treasury"
        title="Treasury"
        sub="Investable cash and stock."
      />
      <NeedsDeployment>
        {({ state: s, deployment: d, config }) => {
          const qty = B(s.balances.treasuryStock) + B(s.balances.vaultStock);
          const mult = B(s.stock.multiplier);
          return (
            <>
              <dl className="r-metrics">
                <Metric label="Cash" value={<UsdAmount value={B(s.balances.treasuryUsd)} symbol={s.usdSymbol === "USDC" ? "USDC" : "tUSD"} size={20} />} sub={s.usdSymbol} />
                <Metric label="NVDA-DEMO" value={<StockAmount value={qty} size={20} />} sub={`${formatStock(B(s.balances.vaultStock), 6)} protected`} />
                <Metric label="Cost basis" value={formatUsd(B(s.treasury.totalCostBasis))} />
                <Metric label="Market value" value={formatUsd(stockValue(qty, B(s.stock.marketPrice)))} sub={`@ ${formatUsd(B(s.stock.marketPrice))}`} />
              </dl>
              <div className="b-grid-2">
                <Card title={<TokenCell symbol="NVDA-DEMO" name="Bounded testnet mock stock" />} action={<Pill tone="amber">Testnet mock</Pill>}>
                  <Kv
                    rows={[
                      ["Name", "NVDA-DEMO Bounded Testnet Mock"],
                      ["Type", "Mock ERC-20 · not a security"],
                      ["Contract", <Addr key="c" address={d!.contracts.MockStockToken} />],
                      ["Raw balance", <span key="r" className="r-mono">{qty.toString()}</span>],
                      ["Multiplier", `${formatUnits(mult, 18)}×`],
                      ["Share-equivalent", formatStock(B(s.stock.vaultShareEquivalent) + B(s.stock.treasuryShareEquivalent))],
                      ["Price source", "Test market (not NAV)"],
                      ["Read at", `block ${s.blockNumber}`],
                    ]}
                  />
                  <p className="r-caption mt-3">
                    Official assets:{" "}
                    <Link href="/stocks" className="b-link">
                      tokenized stocks
                    </Link>
                  </p>
                </Card>
                <Card title="Buy" sub={`Per-trade limit ${formatUsd(B(s.policy.limits.maxStockPurchase))}`}>
                  <AgentAction action="buy-stock" label={`Buy ${formatStock(SCENARIO.quantity)} NVDA-DEMO`} />
                </Card>
              </div>
              <RevenuePolicyCard s={s} canEdit={config.demoAdmin} />
              <Card title="Acquisitions" bodyClass="r-table-wrap">
                {s.treasury.acquisitions.length === 0 ? (
                  <Empty title="No purchases yet" />
                ) : (
                  <table className="r-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Date</th>
                        <th className="r-num">Quantity</th>
                        <th className="r-num">Price</th>
                        <th className="r-num">Cost</th>
                        <th>Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...s.treasury.acquisitions].reverse().map((a) => (
                        <tr key={a.id}>
                          <td className="r-mono">{a.id}</td>
                          <td>{fmtDate(a.timestamp)}</td>
                          <td className="r-num">{formatStock(B(a.stockAmount), 6)}</td>
                          <td className="r-num">{formatUsd(B(a.price))}</td>
                          <td className="r-num">{formatUsd(B(a.cost))}</td>
                          <td>{a.fromRevenue ? <Pill tone="green">Revenue</Pill> : <Pill>Treasury</Pill>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>
            </>
          );
        }}
      </NeedsDeployment>
    </>
  );
}
