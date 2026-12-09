"use client";

import { formatUsd, formatStock, SCENARIO } from "@bounded/shared";
import { B } from "@/lib/client";
import { Card, Metric, PageHead, Pill, Kv, Addr, Alert } from "@/components/ui";
import { UsdAmount } from "@/components/web3";
import { NeedsDeployment, AgentAction, PayoffDiagram, fmtDate, hoursUntil } from "@/components/domain";

export default function ProtectionPage() {
  return (
    <>
      <PageHead
        eyebrow="Protection"
        title="Protection"
        sub="A fully funded put: the right to sell at the strike until expiry."
      />
      <NeedsDeployment>
        {({ state: s }) => {
          const ap = s.protection.activePut?.validForVault ? s.protection.activePut : null;
          const p = s.protection.activePut ?? s.protection.latestPut;
          return (
            <>
              <dl className="r-metrics">
                <Metric label="Protected" value={ap ? formatStock(B(ap.quantity)) : "—"} sub={ap ? "NVDA-DEMO" : "No active put"} />
                <Metric label="Strike" value={ap ? formatUsd(B(ap.strike)) : "—"} />
                <Metric label="Collateral locked" value={<UsdAmount value={B(s.balances.putLocked)} symbol={s.usdSymbol === "USDC" ? "USDC" : "tUSD"} size={20} />} sub={s.usdSymbol} />
                <Metric label="Protected value" value={formatUsd(B(s.protection.protectedValue))} />
              </dl>
              <div className="b-grid-3">
                <Card title="Payoff at expiry">
                  <PayoffDiagram
                    quantity={p ? B(p.quantity) : SCENARIO.quantity}
                    strike={p ? B(p.strike) : SCENARIO.strike}
                    premium={p ? B(p.premium) : SCENARIO.premium}
                    markers={[
                      { price: SCENARIO.fridayPrice, label: "Fri $180", sim: true },
                      { price: SCENARIO.saturdayPrice, label: "Sat $145", sim: true },
                    ]}
                  />
                </Card>
                <Card title="How it works">
                  <ol className="m-0 grid gap-2 pl-4 text-[13px] leading-6 text-[color:var(--ink-3)]">
                    <li>Writer locks {formatUsd((SCENARIO.quantity * SCENARIO.strike) / 10n ** 18n)} up front.</li>
                    <li>Vault pays {formatUsd(SCENARIO.premium)} and holds the put.</li>
                    <li>Until expiry: {formatStock(SCENARIO.quantity)} tokens in, {formatUsd((SCENARIO.quantity * SCENARIO.strike) / 10n ** 18n)} out, one transaction.</li>
                    <li>No oracle. After expiry, no protection.</li>
                  </ol>
                </Card>
              </div>
              <div className="b-grid-2">
                <Card title={p ? `Put #${p.id}` : "No put yet"} action={p && <Pill tone={p.validForVault ? "green" : p.status === "Exercised" ? "ink" : "amber"}>{p.validForVault ? "Valid" : p.status}</Pill>}>
                  {p ? (
                    <Kv
                      rows={[
                        ["Quantity", formatStock(B(p.quantity))],
                        ["Strike", formatUsd(B(p.strike))],
                        ["Premium", formatUsd(B(p.premium))],
                        ["Expiry", `${fmtDate(p.expiry)} (${hoursUntil(p.expiry, s.blockTimestamp)})`],
                        ["Writer", <Addr key="w" address={p.writer} />],
                        ["Holder", <Addr key="h" address={p.holder === "0x0000000000000000000000000000000000000000" ? null : p.holder} />],
                        ["Locked collateral", formatUsd(B(p.collateral))],
                        ["Option status", p.status],
                        ["Exercisable", p.validForVault ? "Yes" : "No"],
                      ]}
                    />
                  ) : (
                    <p className="r-body m-0">No put yet.</p>
                  )}
                </Card>
                <Card title="Actions">
                  <div className="grid gap-4">
                    <AgentAction action="protect" label="Buy protection" />
                    <AgentAction action="exercise" label="Exercise put" variant="ghost" disabled={!s.protection.activePut?.validForVault} />
                  </div>
                </Card>
              </div>
              <p className="r-caption">Limits: it expires, costs a premium, needs the stock in the vault, and the contracts are unaudited.</p>
            </>
          );
        }}
      </NeedsDeployment>
    </>
  );
}
