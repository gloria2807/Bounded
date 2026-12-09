import { baseSepolia } from "viem/chains";

export const CHAIN = baseSepolia;
export const CHAIN_ID = 84532 as const;
export const CHAIN_NAME = "Base Sepolia";
export const X402_NETWORK = "eip155:84532" as const;
export const EXPLORER = "https://sepolia.basescan.org";
export const DEFAULT_RPC = "https://sepolia.base.org";

/** Circle's official USDC on Base Sepolia (what x402 uses by default on this network). */
export const CIRCLE_USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as const;

export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (address: string) => `${EXPLORER}/address/${address}`;
export const shortHash = (h: string, n = 6) => (h.length > 2 * n + 2 ? `${h.slice(0, n + 2)}…${h.slice(-n)}` : h);
