"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { LayoutGrid, FileSearch, Landmark, ShieldCheck, CreditCard, Activity, PlayCircle, Globe2, Settings2 } from "lucide-react";
import { Logo } from "./Logo";
import { WalletButton } from "./WalletButton";
import { ChainBadge } from "./web3";
import { useSystem } from "@/lib/client";

const GROUPS = [
  {
    label: "Agent",
    items: [
      { href: "/", label: "Overview", icon: LayoutGrid },
      { href: "/cycle", label: "Run cycle", icon: PlayCircle },
      { href: "/activity", label: "Activity", icon: Activity },
    ],
  },
  {
    label: "Capital",
    items: [
      { href: "/treasury", label: "Treasury", icon: Landmark },
      { href: "/protection", label: "Protection", icon: ShieldCheck },
      { href: "/credit", label: "Credit", icon: CreditCard },
    ],
  },
  { label: "Revenue", items: [{ href: "/research", label: "Research", icon: FileSearch }] },
  {
    label: "Reference",
    items: [
      { href: "/stocks", label: "Tokenized stocks", icon: Globe2 },
      { href: "/setup", label: "Status", icon: Settings2 },
    ],
  },
];
const ALL = GROUPS.flatMap((g) => g.items);

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { data } = useSystem();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const paused = data?.state?.policy.borrowingPaused;
  const deployed = data?.deployed;
  const current = ALL.find((i) => active(i.href));

  return (
    <div className="b-shell">
      <aside className="b-rail" aria-label="Main navigation">
        <Link href="/" className="px-2 py-1">
          <Logo />
        </Link>
        {GROUPS.map((g) => (
          <div key={g.label}>
            <p className="r-label b-rail__section">{g.label}</p>
            <nav className="grid gap-0.5">
              {g.items.map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} className="b-nav" aria-current={active(href) ? "page" : undefined}>
                  <Icon size={16} aria-hidden />
                  {label}
                </Link>
              ))}
            </nav>
          </div>
        ))}
        <p className="mt-auto px-2 text-[11.5px] leading-5 text-[color:var(--mute)]">
          Base Sepolia testnet · mock stock · unaudited. Not affiliated with Base or Coinbase.
        </p>
      </aside>
      <div className="b-main">
        <header className="b-topbar">
          <div className="flex min-w-0 items-center gap-3">
            <span className="hidden max-[960px]:inline-flex">
              <Logo />
            </span>
            <span className="w3-crumb max-[960px]:hidden">
              Bounded <span aria-hidden>/</span> <strong>{current?.label ?? "Overview"}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`r-live b-topbar__net ${!deployed ? "r-live--idle" : paused ? "r-live--warn" : ""}`}>
              <span className="r-live__dot" />
              {!data ? "Connecting…" : !deployed ? "Not deployed" : paused ? "Borrowing paused" : "Agent active"}
            </span>
            <span className="b-topbar__net">
              <ChainBadge block={data?.state?.blockNumber ?? null} />
            </span>
            <WalletButton />
          </div>
        </header>
        <nav className="b-mobile-nav" aria-label="Sections">
          {ALL.map(({ href, label }) => (
            <Link key={href} href={href} className="b-nav whitespace-nowrap" aria-current={active(href) ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <main className="b-page">{children}</main>
      </div>
    </div>
  );
}
