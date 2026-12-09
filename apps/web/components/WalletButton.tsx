"use client";

import { useState } from "react";
import { useAccount, useBalance, useConnect, useDisconnect, useReadContract, useSwitchChain, useWriteContract, useWaitForTransactionReceipt } from "wagmi";
import { baseSepolia } from "wagmi/chains";
import { Wallet, X, Droplets, ArrowUpRight, LogOut } from "lucide-react";
import { BoundedTestUSDAbi, formatUnits, shortHash } from "@bounded/shared";
import { useSystem } from "@/lib/client";
import { Pill, TxLink, Spinner } from "./ui";
import { AddressChip, BaseMark, Identicon, TokenIcon, UsdAmount } from "./web3";

export function WalletButton() {
  const [open, setOpen] = useState(false);
  const { address, isConnected, chainId } = useAccount();
  const { connectors, connect, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const wrongNetwork = isConnected && chainId !== baseSepolia.id;

  return (
    <div className="relative">
      {isConnected && address ? (
        <button className="w3-chip" style={{ height: 32, cursor: "pointer", border: 0 }} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Identicon address={address} size={22} />
          <span className="w3-chip__mono">{wrongNetwork ? "Wrong network" : shortHash(address, 4)}</span>
        </button>
      ) : (
        <button className="r-btn r-btn--sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Wallet size={14} aria-hidden />
          Connect wallet
        </button>
      )}
      {open && (
        <div className="r-card absolute right-0 top-11 z-40 w-[340px] max-w-[calc(100vw-32px)] p-4" style={{ boxShadow: "var(--shadow-overlay), inset 0 0 0 1px var(--line)" }}>
          <div className="mb-3 flex items-center justify-between">
            <p className="r-card__title">{isConnected ? "Account" : "Connect a wallet"}</p>
            <button className="r-btn r-btn--quiet r-btn--xs" onClick={() => setOpen(false)} aria-label="Close">
              <X size={14} />
            </button>
          </div>
          {!isConnected ? (
            <div className="grid gap-2">
              {connectors.map((c) => (
                <button key={c.uid} className="r-btn r-btn--ghost justify-between" disabled={isPending} onClick={() => connect({ connector: c, chainId: baseSepolia.id })}>
                  <span className="inline-flex items-center gap-2">
                    {c.name === "Base Account" ? <BaseMark size={18} /> : <Wallet size={16} />}
                    {c.name === "Injected" ? "Browser wallet" : c.name}
                  </span>
                  {isPending && <Spinner />}
                </button>
              ))}
              <p className="r-caption m-0 mt-1">Use a test-only wallet on Base Sepolia.</p>
              {error && <p className="m-0 text-[12px] text-[color:var(--signal)]">{error.message.split("\n")[0]}</p>}
            </div>
          ) : (
            <ConnectedPanel address={address!} wrongNetwork={wrongNetwork} onSwitch={() => switchChain({ chainId: baseSepolia.id })} switching={switching} onDisconnect={() => disconnect()} />
          )}
        </div>
      )}
    </div>
  );
}

function ConnectedPanel({ address, wrongNetwork, onSwitch, switching, onDisconnect }: { address: `0x${string}`; wrongNetwork: boolean; onSwitch: () => void; switching: boolean; onDisconnect: () => void }) {
  const { data: sys } = useSystem();
  const usdAddr = sys?.deployment?.contracts.USD;
  const symbol = sys?.state?.usdSymbol === "USDC" || sys?.deployment?.usdMode === "external" ? "USDC" : "tUSD";
  const eth = useBalance({ address, chainId: baseSepolia.id });
  const usd = useReadContract({ address: usdAddr, abi: BoundedTestUSDAbi, functionName: "balanceOf", args: [address], chainId: baseSepolia.id, query: { enabled: Boolean(usdAddr), refetchInterval: 6000 } });
  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const receipt = useWaitForTransactionReceipt({ hash, chainId: baseSepolia.id });
  const mock = sys?.deployment?.usdMode === "mock-tusd";

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <AddressChip address={address} />
        {wrongNetwork ? <Pill tone="red">Wrong network</Pill> : <span className="inline-flex items-center gap-1.5 text-[12px]"><BaseMark size={12} /> Base Sepolia</span>}
      </div>
      {wrongNetwork && (
        <button className="r-btn r-btn--sm" onClick={onSwitch} disabled={switching}>
          {switching && <Spinner />} Switch to Base Sepolia
        </button>
      )}
      <div className="r-card">
        <div className="flex items-center justify-between px-3 py-2.5">
          <span className="inline-flex items-center gap-2 text-[13px]">
            <TokenIcon symbol="ETH" size={20} /> ETH
          </span>
          <span className="w3-amt">{eth.data ? formatUnits(eth.data.value, 18).slice(0, 8) : "…"}</span>
        </div>
        <div className="flex items-center justify-between border-t border-[color:var(--line)] px-3 py-2.5">
          <span className="inline-flex items-center gap-2 text-[13px]">
            <TokenIcon symbol={symbol} size={20} /> {symbol}
          </span>
          {usd.data !== undefined ? <UsdAmount value={usd.data as bigint} symbol={symbol} size={0} /> : <span className="w3-amt">{usdAddr ? "…" : "—"}</span>}
        </div>
      </div>
      {mock && usdAddr ? (
        <div className="grid gap-1">
          <button
            className="r-btn r-btn--ghost r-btn--sm"
            disabled={isPending || wrongNetwork || receipt.isLoading}
            onClick={() =>
              writeContract({
                address: usdAddr,
                abi: BoundedTestUSDAbi,
                functionName: "faucet",
                chainId: baseSepolia.id,
                ...(sys?.config.builderSuffix ? { dataSuffix: sys.config.builderSuffix } : {}),
              })
            }
          >
            {isPending || receipt.isLoading ? <Spinner /> : <Droplets size={14} />} Get 100 tUSD
          </button>
          {hash && <TxLink hash={hash} status={receipt.isSuccess ? "success" : receipt.isError ? "reverted" : "pending"} />}
          {error && <p className="m-0 text-[12px] text-[color:var(--signal)]">{error.message.split("\n")[0]}</p>}
        </div>
      ) : (
        <a className="r-btn r-btn--ghost r-btn--sm" href="https://faucet.circle.com" target="_blank" rel="noreferrer">
          <Droplets size={14} /> Get test USDC (Circle faucet) <ArrowUpRight size={12} />
        </a>
      )}
      <button className="r-btn r-btn--quiet r-btn--sm" onClick={onDisconnect}>
        <LogOut size={14} /> Disconnect
      </button>
    </div>
  );
}
