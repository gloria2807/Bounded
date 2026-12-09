"use client";

import { useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { baseSepolia } from "wagmi/chains";
import { useQueryClient } from "@tanstack/react-query";
import { wrapFetchWithPayment, x402Client, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import { formatUsd, X402_NETWORK } from "@bounded/shared";
import type { ResearchReport } from "@bounded/agent/research";
import { postJson, useSystem } from "@/lib/client";
import { Alert, Card, Kv, Spinner, TxLink, Addr } from "./ui";
import { UsdAmount } from "./web3";

type Phase = { key: string; label: string; state: "todo" | "doing" | "done" | "error"; detail?: string };

const INITIAL: Phase[] = [
  { key: "request", label: "Request report", state: "todo" },
  { key: "402", label: "HTTP 402 Payment Required", state: "todo" },
  { key: "sign", label: "Sign payment", state: "todo" },
  { key: "settle", label: "Settled onchain", state: "todo" },
  { key: "deliver", label: "Report delivered", state: "todo" },
];

interface Requirements {
  amount?: string;
  asset?: string;
  payTo?: string;
  network?: string;
}

function decodeRequired(header: string | null): Requirements | null {
  if (!header) return null;
  try {
    const obj = JSON.parse(atob(header)) as { accepts?: Requirements[] };
    return obj.accepts?.[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Buy a $0.05 report over x402, either from the connected browser wallet or from the server-side
 * demo customer wallet. Every phase reflects a real HTTP response or onchain settlement.
 */
export function PayForReport({ onReport }: { onReport: (r: ResearchReport, settlementTx: string | null) => void }) {
  const qc = useQueryClient();
  const { data: sys } = useSystem();
  const { isConnected, chainId } = useAccount();
  const { data: walletClient } = useWalletClient({ chainId: baseSepolia.id });
  const [phases, setPhases] = useState<Phase[]>(INITIAL);
  const [req, setReq] = useState<Requirements | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (key: string, state: Phase["state"], detail?: string) => setPhases((ps) => ps.map((p) => (p.key === key ? { ...p, state, detail } : p)));
  const reset = () => {
    setPhases(INITIAL);
    setReq(null);
    setTx(null);
    setError(null);
  };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["state"] });
    qc.invalidateQueries({ queryKey: ["activity"] });
    qc.invalidateQueries({ queryKey: ["reports"] });
  };

  async function payWithWallet() {
    if (!walletClient) return;
    reset();
    setBusy(true);
    const url = "/api/research/report?symbol=NVDA-DEMO";
    try {
      set("request", "doing");
      const probe = await fetch(url);
      set("request", "done", `GET ${url}`);
      if (probe.status !== 402) throw new Error(`Expected HTTP 402 but got ${probe.status}: ${(await probe.text()).slice(0, 200)}`);
      const r = decodeRequired(probe.headers.get("payment-required"));
      setReq(r);
      set("402", "done", r ? `Pay ${formatUsd(BigInt(r.amount ?? "0"))} to ${r.payTo}` : "Requirements received");
      set("sign", "doing", "Approve the signature request in your wallet");
      const account = walletClient.account;
      const signer = {
        address: account.address,
        signTypedData: (m: { domain: Record<string, unknown>; types: Record<string, unknown>; primaryType: string; message: Record<string, unknown> }) =>
          walletClient.signTypedData({ account, ...(m as object) } as Parameters<typeof walletClient.signTypedData>[0]),
      };
      const client = new x402Client().register(X402_NETWORK, new ExactEvmScheme(signer));
      // Spend controls: only pay in this deployment's dollar token, at most $0.10 per payment.
      const usdAsset = sys?.deployment?.contracts.USD;
      if (usdAsset) client.setSpendControls({ allowedAssets: [{ network: X402_NETWORK, asset: usdAsset, maxAmountPerPayment: "100000" }] });
      const paid = wrapFetchWithPayment(fetch, client);
      const res = await paid(url);
      set("sign", "done", "EIP-3009 authorization signed (no gas needed)");
      const header = res.headers.get("PAYMENT-RESPONSE");
      const settlement = header ? decodePaymentResponseHeader(header) : null;
      const body = (await res.json().catch(() => null)) as { report?: ResearchReport; error?: string } | null;
      if (!res.ok || !settlement?.success || !body?.report) {
        set("settle", "error", settlement?.errorReason ?? body?.error ?? `HTTP ${res.status}`);
        throw new Error(`Payment not settled: ${settlement?.errorReason ?? settlement?.errorMessage ?? body?.error ?? `HTTP ${res.status}`}`);
      }
      setTx(settlement.transaction);
      set("settle", "done", `Settled in ${settlement.transaction}`);
      set("deliver", "done", `Report ${body.report.id.slice(0, 8)} received`);
      onReport(body.report, settlement.transaction);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      setPhases((ps) => ps.map((p) => (p.state === "doing" ? { ...p, state: "error" } : p)));
    } finally {
      setBusy(false);
      refresh();
    }
  }

  async function payWithDemoCustomer() {
    reset();
    setBusy(true);
    set("request", "doing");
    try {
      const r = await postJson<{ ok: boolean; steps: { step: string; detail: string }[]; settlement?: { transaction: string; success: boolean; errorReason?: string }; report?: ResearchReport; error?: string }>("/api/demo/pay");
      for (const s of r.steps) {
        if (s.step === "request") set("request", "done", s.detail);
        if (s.step === "402") set("402", "done", s.detail);
        if (s.step === "sign") set("sign", "done", s.detail);
        if (s.step === "settled") set("settle", "done", s.detail);
        if (s.step === "delivered") set("deliver", "done", s.detail);
        if (s.step === "failed" || s.step === "error") set("settle", "error", s.detail);
      }
      if (!r.ok || !r.report) throw new Error(r.error ?? "Payment failed");
      setTx(r.settlement?.transaction ?? null);
      onReport(r.report, r.settlement?.transaction ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhases((ps) => ps.map((p) => (p.state === "doing" ? { ...p, state: "error" } : p)));
    } finally {
      setBusy(false);
      refresh();
    }
  }

  const wrongNet = isConnected && chainId !== baseSepolia.id;
  return (
    <Card title="Buy a report" sub="$0.05 via x402 · delivered after settlement">
      <div className="grid gap-4">
        <Kv
          rows={[
            ["Price", <UsdAmount key="p" value={50_000n} symbol={sys?.state?.usdSymbol === "USDC" ? "USDC" : "tUSD"} />],
            ["Network", "Base Sepolia (eip155:84532)"],
            ["Token", sys?.config.price?.label ?? "—"],
            ["Recipient", sys?.deployment ? <Addr key="r" address={sys.deployment.contracts.RevenueSplitter} label="RevenueSplitter" /> : "not deployed"],
          ]}
        />
        <div className="flex flex-wrap gap-2">
          <button className="r-btn r-btn--sm" disabled={busy || !isConnected || wrongNet || !walletClient || !sys?.deployed} onClick={payWithWallet}>
            {busy && <Spinner />} Pay with my wallet
          </button>
          <button className="r-btn r-btn--ghost r-btn--sm" disabled={busy || !sys?.config.keys.customer || !sys?.deployed} onClick={payWithDemoCustomer}>
            Pay as test customer
          </button>
        </div>
        {!isConnected && <p className="r-caption m-0">Connect a wallet with test USDC, or pay as the test customer.</p>}
        <ol className="m-0 grid gap-2 p-0" style={{ listStyle: "none" }}>
          {phases.map((p) => (
            <li key={p.key} className="flex items-start gap-2 text-[13px]">
              {p.state === "done" ? <CheckCircle2 size={16} color="var(--brand)" /> : p.state === "error" ? <XCircle size={16} color="var(--signal)" /> : p.state === "doing" ? <Spinner size={16} /> : <CircleDashed size={16} color="var(--faint)" />}
              <span>
                <span className="text-[color:var(--ink)]">{p.label}</span>
                {p.detail && <span className="block text-[12px] text-[color:var(--mute)] break-all">{p.detail}</span>}
              </span>
            </li>
          ))}
        </ol>
        {req && <p className="r-caption m-0">402 requirements: {formatUsd(BigInt(req.amount ?? "0"))} on {req.network} to {req.payTo}</p>}
        {tx && (
          <Alert tone="success" title="Payment settled onchain">
            <TxLink hash={tx} /> · funds are in RevenueSplitter.
          </Alert>
        )}
        {error && <Alert tone="error" title="Payment did not complete">{error}</Alert>}
      </div>
    </Card>
  );
}
