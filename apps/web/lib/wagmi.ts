"use client";

import { createConfig, http } from "wagmi";
import { baseSepolia } from "wagmi/chains";
import { injected, baseAccount } from "wagmi/connectors";

/**
 * Wallet stack: wagmi + viem on Base Sepolia only. Users can connect any browser-extension wallet
 * (Coinbase Wallet, MetaMask, Rabby...) or a Base Account. No private keys ever touch the browser.
 */
export const wagmiConfig = createConfig({
  chains: [baseSepolia],
  connectors: [injected(), baseAccount({ appName: "Bounded (testnet)", preference: { telemetry: false } })],
  transports: { [baseSepolia.id]: http() },
  ssr: true,
});
