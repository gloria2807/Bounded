"use client";

import { formatUsd, formatStock, formatBps, stockValue, scenarioMath, SCENARIO } from "@bounded/shared";
import { B } from "@/lib/client";
import { Card, Metric, PageHead, Pill, Kv, SimBadge } from "@/components/ui";
import { HealthBar } from "@/components/web3";
import { NeedsDeployment, AgentAction, fmtDate, hoursUntil } from "@/components/domain";

export default function CreditPage() {
  return (
    <>
      <PageHead
        eyebrow="Credit"
        title="Credit"
        sub="Sized from protected value, not market price."
      />
      <NeedsDeployment>
        {({ state: s }) => {
          const debt = B(s.credit.debt);
          const limit = B(s.credit.creditLimit);
          const repaid = B(s.credit.totalRepaid);
          const borrowed = B(s.credit.totalBorrowed);
          const mv = stockValue(B(s.balances.vaultStock), B(s.stock.marketPrice));
          const sat = scenarioMath(SCENARIO.saturdayPrice);
          const fri = scenarioMath(SCENARIO.fridayPrice);
          return (
            <>
              <dl className="r-metrics">
                <Metric label="Pool liquidity" value={formatUsd(B(s.credit.availableLiquidity))} />
                <Metric label="Protected value" value={formatUsd(B(s.protection.protectedValue))} sub={`Market ${formatUsd(mv)}`} />
                <Metric label="Credit limit" value={formatUsd(limit)} sub={`${formatBps(B(s.credit.maxLtvBps))} LTV${B(s.credit.haircutBps) > 0n ? ` − ${formatBps(B(s.credit.haircutBps))} haircut` : ""}`} />
                <Metric label="Available credit" value={formatUsd(B(s.credit.availableCredit))} sub={s.policy.borrowingPaused ? "Paused" : undefined} />
                <Metric label="Principal" value={formatUsd(B(s.credit.principal))} sub={s.credit.loanStatus} />
                <Metric label="Interest" value={formatUsd(B(s.credit.interest))} sub={`${formatBps(B(s.credit.aprBps))} APR`} />
                <Metric label="Due" value={debt > 0n ? hoursUntil(s.credit.maturity, s.blockTimestamp) : "—"} sub={debt > 0n ? fmtDate(s.credit.maturity) : undefined} />
                <Metric label="Repaid" value={borrowed > 0n ? `${repaid >= borrowed ? 100 : Number((repaid * 100n) / borrowed)}%` : "—"} meter={borrowed > 0n ? (repaid >= borrowed ? 100 : Number((repaid * 100n) / borrowed)) : 0} sub={`${formatUsd(repaid)} of ${formatUsd(borrowed)}`} />
              </dl>

              <Card title="Position health" sub="Debt against the protected limit. A price drop does not move the limit while the put is valid.">
                <HealthBar debt={debt} limit={limit} protectedValue={B(s.protection.protectedValue)} />
              </Card>

              <div className="b-grid-2">
                <Card title="Limit">
                  <Kv
                    rows={[
                      ["Covered stock", formatStock(B(s.protection.activePut?.quantity ?? "0") < B(s.balances.vaultStock) ? B(s.protection.activePut?.quantity ?? "0") : B(s.balances.vaultStock))],
                      ["× strike", formatUsd(B(s.protection.activePut?.strike ?? "0"))],
                      ["= protected value", formatUsd(B(s.protection.protectedValue))],
                      [`× max LTV ${formatBps(B(s.credit.maxLtvBps))}`, formatUsd(limit)],
                      ["− outstanding debt", formatUsd(debt)],
                      ["= available", formatUsd(B(s.credit.availableCredit))],
                      ["Put expires", fmtDate(s.protection.protectionExpiry)],
                      ["Loan must end by", `expiry − ${Number(B(s.credit.maturityBuffer) / 3600n)}h`],
                    ]}
                  />
                </Card>
                <Card title="vs. a 50% market-value loan" sim action={<SimBadge />}>
                  <table className="r-table">
                    <thead>
                      <tr>
                        <th></th>
                        <th className="r-num">Friday $180</th>
                        <th className="r-num">Saturday $145</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Market value</td>
                        <td className="r-num">{formatUsd(fri.marketValue)}</td>
                        <td className="r-num">{formatUsd(sat.marketValue)}</td>
                      </tr>
                      <tr>
                        <td>Market-value limit</td>
                        <td className="r-num">{formatUsd(fri.conventionalLimit)}</td>
                        <td className="r-num" style={{ color: "var(--signal)" }}>{formatUsd(sat.conventionalLimit)}</td>
                      </tr>
                      <tr>
                        <td>Bounded limit</td>
                        <td className="r-num">{formatUsd(fri.boundedLimit)}</td>
                        <td className="r-num" style={{ color: "var(--brand-deep)" }}>{formatUsd(sat.boundedLimit)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="r-caption mt-3">Illustrative comparison only.</p>
                </Card>
              </div>

              <div className="b-grid-2">
                <Card title="Actions">
                  <div className="grid gap-4">
                    <AgentAction action="borrow" label={`Borrow ${formatUsd(SCENARIO.borrow)}`} disabled={B(s.protection.protectedValue) === 0n} />
                    <AgentAction action="over-limit" label={`Request ${formatUsd(SCENARIO.overLimitRequest)}`} variant="ghost" />
                  </div>
                </Card>
                <Card title="Status">
                  <Kv
                    rows={[
                      ["Borrowing", s.policy.borrowingPaused ? <Pill key="p" tone="amber">Paused</Pill> : <Pill key="o" tone="green">Open</Pill>],
                      ["Loan status", s.credit.loanStatus],
                      ["Per-draw limit", formatUsd(B(s.policy.limits.maxBorrowPerDraw))],
                      ["Max loan duration", `${Number(B(s.credit.maxLoanDuration) / 86400n)} days`],
                      ["Repayment order", "Interest → principal → treasury"],
                      ["Price liquidation", "None"],
                    ]}
                  />
                </Card>
              </div>
            </>
          );
        }}
      </NeedsDeployment>
    </>
  );
}
