"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Copy, Check, ArrowUpRight, CheckCircle2, XCircle, X, Loader2 } from "lucide-react";
import { addressUrl, txUrl, shortHash, formatUsd, formatStock } from "@bounded/shared";
const Spinner = ({ size = 14 }: { size?: number }) => <Loader2 size={size} className="r-spinner" aria-hidden />;

// ------------------------------------------------------------------ token + chain marks
export type TokenSymbol = "USDC" | "tUSD" | "NVDA-DEMO" | "ETH";

/** Simple, recognisable token marks drawn in SVG (no external images). */
export function TokenIcon({ symbol, size = 24 }: { symbol: TokenSymbol | string; size?: number }) {
  if (symbol === "USDC" || symbol === "tUSD") {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <circle cx="16" cy="16" r="16" fill={symbol === "USDC" ? "#2775CA" : "#64748b"} />
        <path d="M20.2 18.4c0-2.2-1.3-3-4-3.3-1.9-.3-2.3-.8-2.3-1.7s.7-1.5 1.9-1.5c1.1 0 1.8.4 2.1 1.3.1.2.3.3.5.3h1c.3 0 .5-.2.5-.5-.3-1.4-1.4-2.5-2.9-2.7V8.9c0-.3-.2-.5-.6-.5h-.9c-.3 0-.5.2-.6.5v1.4c-1.9.3-3.1 1.5-3.1 3.1 0 2.1 1.3 2.9 3.9 3.2 1.8.3 2.4.7 2.4 1.7s-.9 1.7-2.1 1.7c-1.6 0-2.2-.7-2.4-1.6-.1-.2-.3-.4-.5-.4h-1.1c-.3 0-.5.2-.5.5.3 1.6 1.3 2.7 3.3 3v1.4c0 .3.2.5.6.5h.9c.3 0 .5-.2.6-.5v-1.4c1.9-.3 3.2-1.6 3.2-3.3Z" fill="#fff" />
        <path d="M12.6 25c-4.9-1.8-7.4-7.2-5.6-12 .9-2.6 3-4.6 5.6-5.6.3-.1.5-.4.5-.7v-.9c0-.3-.2-.5-.5-.5h-.1C6.6 7.1 3.3 13 5.1 18.9c1.1 3.5 3.8 6.2 7.3 7.3.3.1.6 0 .6-.3v-.9c.1-.3-.1-.6-.4-.7Zm6.8-19.7c-.3-.1-.6 0-.6.3v.9c0 .3.2.6.5.7 4.9 1.8 7.4 7.2 5.6 12-.9 2.6-3 4.6-5.6 5.6-.3.1-.5.4-.5.7v.9c0 .3.2.5.5.5h.1c5.9-1.8 9.2-7.7 7.4-13.6-1.1-3.6-3.8-6.3-7.4-7.4Z" fill="#fff" />
      </svg>
    );
  }
  if (symbol === "ETH") {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <circle cx="16" cy="16" r="16" fill="#eef0f3" />
        <path d="M16 5.5v7.8l6.6 2.9L16 5.5Z" fill="#343434" opacity=".6" />
        <path d="M16 5.5 9.4 16.2l6.6-2.9V5.5Z" fill="#343434" />
        <path d="M16 21.3v5.2l6.6-9.1-6.6 3.9Z" fill="#343434" opacity=".6" />
        <path d="M16 26.5v-5.2l-6.6-3.9 6.6 9.1Z" fill="#343434" />
        <path d="m16 20.1 6.6-3.9-6.6-2.9v6.8Z" fill="#343434" opacity=".2" />
        <path d="m9.4 16.2 6.6 3.9v-6.8l-6.6 2.9Z" fill="#343434" opacity=".6" />
      </svg>
    );
  }
  // NVDA-DEMO: mock stock token. Dashed ring signals "testnet mock".
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="15" fill="#0a0a0b" />
      <circle cx="16" cy="16" r="15" fill="none" stroke="#76B900" strokeWidth="2" strokeDasharray="3 2.4" />
      <path d="M10 21V11h2.4l5.2 6.4V11H20v10h-2.3l-5.3-6.5V21H10Z" fill="#76B900" />
    </svg>
  );
}

export function BaseMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="7" fill="#0052FF" />
    </svg>
  );
}

// ------------------------------------------------------------------ identicon
function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic 5x5 mirrored avatar from an address (blockie-style). */
export function Identicon({ address, size = 20 }: { address: string; size?: number }) {
  const a = address.toLowerCase();
  const seed = hash32(a);
  const hue = seed % 360;
  const fg = `hsl(${hue} 65% 45%)`;
  const bg = `hsl(${(hue + 40) % 360} 70% 92%)`;
  const cells: [number, number][] = [];
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      if ((hash32(`${a}:${x}:${y}`) & 1) === 1) {
        cells.push([x, y]);
        if (x < 2) cells.push([4 - x, y]);
      }
    }
  }
  return (
    <svg width={size} height={size} viewBox="0 0 5 5" style={{ borderRadius: "50%", flex: "0 0 auto" }} aria-hidden shapeRendering="crispEdges">
      <rect width="5" height="5" fill={bg} />
      {cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={fg} />
      ))}
    </svg>
  );
}

// ------------------------------------------------------------------ chips
function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard unavailable */
    }
  }, []);
  return { copied, copy };
}

export function AddressChip({ address, label }: { address?: string | null; label?: string }) {
  const { copied, copy } = useCopy();
  if (!address) return <span className="r-caption">not set</span>;
  return (
    <span className="w3-chip" title={address}>
      <Identicon address={address} size={20} />
      {label && <span>{label}</span>}
      <span className="w3-chip__mono">{shortHash(address, 4)}</span>
      <button type="button" onClick={() => copy(address)} aria-label="Copy address">
        {copied ? <Check size={12} /> : <Copy size={12} />}
      </button>
      <a href={addressUrl(address)} target="_blank" rel="noreferrer" aria-label="View on BaseScan">
        <ArrowUpRight size={12} />
      </a>
    </span>
  );
}

export function TxChip({ hash, status }: { hash: string; status?: "success" | "reverted" | "pending" }) {
  return (
    <a className="w3-chip w3-chip--plain" href={txUrl(hash)} target="_blank" rel="noreferrer" title={hash} style={{ color: "var(--chain)" }}>
      {status && <span className={`r-dot ${status === "success" ? "r-dot--ok" : status === "reverted" ? "r-dot--error" : "r-dot--warn"}`} />}
      <span className="w3-chip__mono">{shortHash(hash, 4)}</span>
      <ArrowUpRight size={12} />
    </a>
  );
}

export function ChainBadge({ block }: { block?: string | null }) {
  return (
    <span className="w3-chip w3-chip--plain" title="Connected network">
      <BaseMark size={14} />
      <span>Base Sepolia</span>
      {block && (
        <>
          <span className="r-live__dot" style={{ width: 6, height: 6, borderRadius: 3, background: "var(--brand)", position: "relative" }} />
          <span className="w3-block">#{block}</span>
        </>
      )}
    </span>
  );
}

/** Token row: icon + symbol + name (Roster's market-list style). */
export function TokenCell({ symbol, name }: { symbol: TokenSymbol | string; name: string }) {
  return (
    <span className="w3-token">
      <TokenIcon symbol={symbol} size={28} />
      <span className="grid">
        <span className="w3-token__sym">{symbol}</span>
        <span className="w3-token__name">{name}</span>
      </span>
    </span>
  );
}

export function UsdAmount({ value, symbol = "USDC", size = 16 }: { value: bigint; symbol?: TokenSymbol; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <TokenIcon symbol={symbol} size={size} />
      <span className="w3-amt">{formatUsd(value).replace("$", "")}</span>
    </span>
  );
}

export function StockAmount({ value, size = 16 }: { value: bigint; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <TokenIcon symbol="NVDA-DEMO" size={size} />
      <span className="w3-amt">{formatStock(value, 6)}</span>
    </span>
  );
}

/** Lending-protocol style LTV bar: debt vs limit, with the limit marked. */
export function HealthBar({ debt, limit, protectedValue }: { debt: bigint; limit: bigint; protectedValue: bigint }) {
  const pct = (x: bigint) => (protectedValue > 0n ? Number((x * 10_000n) / protectedValue) / 100 : 0);
  const used = Math.min(100, pct(debt));
  const mark = Math.min(100, pct(limit));
  const ratio = limit > 0n ? Number((debt * 100n) / limit) : 0;
  return (
    <div className="grid gap-2">
      <div className="w3-health" aria-label={`Debt is ${ratio}% of the limit`}>
        <span className="w3-health__fill" style={{ width: `${used}%` }} />
        {protectedValue > 0n && <span className="w3-health__mark" style={{ left: `${mark}%` }} title="Credit limit" />}
      </div>
      <div className="flex justify-between text-[11.5px] text-[color:var(--mute)]">
        <span>LTV {used.toFixed(1)}%</span>
        <span>Limit {mark.toFixed(0)}% of protected value</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ toasts
interface Toast {
  id: number;
  title: string;
  hash?: string;
  state: "pending" | "success" | "error";
  detail?: string;
}

const ToastCtx = createContext<{ push: (t: Omit<Toast, "id">) => number; update: (id: number, t: Partial<Toast>) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-3), { ...t, id }]);
    return id;
  }, []);
  const update = useCallback((id: number, t: Partial<Toast>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...t } : x))), []);
  useEffect(() => {
    const done = items.filter((t) => t.state !== "pending");
    if (!done.length) return;
    const timer = setTimeout(() => setItems((xs) => xs.filter((x) => x.state === "pending" || !done.some((d) => d.id === x.id))), 7000);
    return () => clearTimeout(timer);
  }, [items]);
  return (
    <ToastCtx.Provider value={{ push, update }}>
      {children}
      <div className="w3-toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="w3-toast">
            <span className="mt-0.5">
              {t.state === "pending" ? <Spinner size={16} /> : t.state === "success" ? <CheckCircle2 size={16} color="var(--brand)" /> : <XCircle size={16} color="var(--signal)" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="m-0 font-medium text-[color:var(--ink)]">{t.title}</p>
              <p className="m-0 text-[12px] text-[color:var(--mute)]">
                {t.state === "pending" ? "Waiting for Base Sepolia…" : t.detail}
              </p>
              {t.hash && (
                <div className="mt-1.5">
                  <TxChip hash={t.hash} status={t.state === "success" ? "success" : t.state === "error" ? "reverted" : "pending"} />
                </div>
              )}
            </div>
            <button className="r-btn r-btn--quiet r-btn--xs" style={{ height: 22, padding: "0 4px" }} onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))} aria-label="Dismiss">
              <X size={12} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToasts() {
  const ctx = useContext(ToastCtx);
  return ctx ?? { push: () => 0, update: () => undefined };
}
