"use client";

import { useState } from "react";
import { formatUsd, formatStock } from "@bounded/shared";
import { B, useActivity } from "@/lib/client";
import { Card, PageHead, EntryCard, Empty, Alert, TxLink, Pill, Skeleton } from "@/components/ui";

const LABELS: Record<string, string> = {
  RevenueReceived: "x402 payment received",
  RevenueAllocated: "Revenue allocated",
  ReserveFunded: "Reserve funded",
  TreasuryFunded: "Treasury funded",
  StockAcquired: "Stock purchase",
  StockPurchased: "Market sale",
  StockMovedToCreditVault: "Collateral transfer to vault",
  UsdMovedToCreditVault: "Premium budget to vault",
  PutWritten: "Put written (collateral locked)",
  PutPurchased: "Put purchase",
  ProtectionPurchased: "Protection active",
  PutExercised: "Put exercise",
  ExerciseSettled: "Exercise settled",
  LoanDrawn: "Credit draw",
  Borrowed: "Credit draw",
  LoanRepaid: "Debt repayment",
  Repaid: "Debt repayment",
  BorrowingPaused: "Borrowing paused",
  BorrowingUnpaused: "Borrowing resumed",
  LoanDefaulted: "Loan default",
  LoanRecovered: "Default recovery",
  CollateralReleased: "Collateral released",
  ExpensePaid: "Operating expense",
  RevenueEarmarked: "Revenue earmarked for stock",
  RevenueInvested: "Revenue invested in stock",
  WorkingCapitalDrawn: "Working capital drawn",
  InvestShareSet: "Invest share set",
  UsdWithdrawn: "Cash withdrawn (governance)",
  StockWithdrawn: "Stock withdrawn (governance)",
  LiquidityDeposited: "Lender deposit",
  ProtectionReleased: "Protection released",
};

function describe(event: string, a: Record<string, string>): string {
  const u = (k: string) => (a[k] ? formatUsd(B(a[k])) : "");
  const st = (k: string) => (a[k] ? formatStock(B(a[k])) : "");
  switch (event) {
    case "RevenueReceived":
      return `${u("value")} from ${a.from?.slice(0, 10)}…`;
    case "RevenueAllocated":
      return `${u("amount")} → reserve ${u("toReserve")}, repayment ${u("toRepayment")}, treasury ${u("toTreasury")}`;
    case "StockAcquired":
      return `${st("stockAmount")} NVDA-DEMO for ${u("cost")}`;
    case "PutWritten":
      return `#${a.putId}: ${st("quantity")} @ ${u("strike")}, ${u("collateral")} locked`;
    case "PutExercised":
      return `#${a.putId}: ${st("stockDelivered")} NVDA-DEMO → writer, ${u("usdPaid")} → vault`;
    case "RevenueEarmarked":
      return `${u("earmarked")} of ${u("revenue")} · ${u("revenueToInvest")} waiting`;
    case "RevenueInvested":
      return `${st("stockAmount")} NVDA-DEMO for ${u("cost")}`;
    case "WorkingCapitalDrawn":
      return `${u("amount")} to operating reserve · debt ${u("debt")}`;
    case "ExpensePaid":
      return `${u("amount")} · ${a.memo ?? ""}`;
    case "InvestShareSet":
      return `${Number(a.investBps ?? 0) / 100}%`;
    case "Borrowed":
      return `${u("amount")}`;
    case "Repaid":
      return `${u("applied")} applied`;
    case "UsdWithdrawn":
    case "UsdMovedToCreditVault":
    case "LiquidityDeposited":
    case "LiquidityWithdrawn":
      return u("amount");
    case "StockMovedToCreditVault":
    case "StockWithdrawn":
      return `${st("amount")} NVDA-DEMO`;
    case "PutPurchased":
      return `#${a.putId} · premium ${u("premium")}`;
    case "ProtectionPurchased":
      return `#${a.putId}: ${st("quantity")} @ ${u("strike")}`;
    case "StockPurchased":
      return `${st("stockAmount")} NVDA-DEMO for ${u("cost")}`;
    case "LoanDrawn":
      return `${u("amount")} (limit ${u("creditLimit")})`;
    case "LoanRepaid":
      return `interest ${u("interestPaid")}, principal ${u("principalPaid")}, remaining ${u("remainingDebt")}`;
    case "ExerciseSettled":
      return `proceeds ${u("proceeds")}, repaid ${u("debtRepaid")}, surplus ${u("surplusToTreasury")}`;
    case "TreasuryFunded":
      return `${u("amount")} · ${a.source ?? ""}`;
    case "ReserveFunded":
      return u("amount");
    case "BorrowingPaused":
      return a.reason ?? "";
    default:
      return Object.entries(a)
        .slice(0, 3)
        .map(([k, v]) => `${k}: ${v.length > 14 ? `${v.slice(0, 10)}…` : v}`)
        .join(" · ");
  }
}

const SETUP_EVENTS = new Set(["OwnershipTransferred", "DestinationBlocked", "PayeeSet", "CategorySet", "VaultApproval", "CreditVaultSet", "CreditPoolSet", "SplitSet", "RiskParamsSet", "PriceSet", "LimitsSet", "PermissionsSet", "AgentSet"]);

export default function ActivityPage() {
  const { data, isLoading } = useActivity();
  const [tab, setTab] = useState<"chain" | "agent">("chain");
  const [showSetup, setShowSetup] = useState(false);
  const events = (data?.events ?? []).filter((e) => showSetup || !SETUP_EVENTS.has(e.event));
  const rejected = data?.journal.filter((e) => e.kind === "rejected" || e.status === "reverted" || e.status === "blocked-before-submit") ?? [];
  return (
    <>
      <PageHead
        eyebrow="Activity"
        title="Activity"
      />
      <div className="r-tabs flex gap-1" role="tablist">
        <button role="tab" aria-selected={tab === "chain"} className={`r-btn r-btn--xs ${tab === "chain" ? "" : "r-btn--ghost"}`} onClick={() => setTab("chain")}>
          Onchain {data ? `(${events.length})` : ""}
        </button>
        <button role="tab" aria-selected={tab === "agent"} className={`r-btn r-btn--xs ${tab === "agent" ? "" : "r-btn--ghost"}`} onClick={() => setTab("agent")}>
          Agent {data ? `(${data.journal.length})` : ""}
        </button>
        {rejected.length > 0 && <Pill tone="red">{rejected.length} rejected</Pill>}
        {tab === "chain" && (
          <label className="ml-auto flex items-center gap-2 text-[12px] text-[color:var(--mute)]">
            <input type="checkbox" checked={showSetup} onChange={(e) => setShowSetup(e.target.checked)} /> Show setup events
          </label>
        )}
      </div>
      {isLoading && <Card><Skeleton lines={5} /></Card>}
      {data?.eventsError && tab === "chain" && <Alert tone="warning" title="Could not read events">{data.eventsError}</Alert>}
      {tab === "chain" && data && (
        <Card bodyClass="r-table-wrap">
          {events.length === 0 ? (
            <Empty title="No events yet" />
          ) : (
            <table className="r-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Event</th>
                  <th>Contract</th>
                  <th>Details</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={`${e.txHash}-${e.logIndex}`}>
                    <td className="whitespace-nowrap r-caption">{e.timestamp ? new Date(e.timestamp).toLocaleString() : `block ${e.blockNumber}`}</td>
                    <td className="font-medium">{LABELS[e.event] ?? e.event}</td>
                    <td className="r-mono">{e.contract}</td>
                    <td className="text-[12px] text-[color:var(--graphite)]">{describe(e.event, e.args)}</td>
                    <td>
                      <TxLink hash={e.txHash} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
      {tab === "agent" && data && (
        <Card bodyClass="">
          {data.journal.length === 0 ? <Empty title="No agent activity yet" /> : data.journal.map((e) => <EntryCard key={e.id} entry={e} />)}
        </Card>
      )}
    </>
  );
}
