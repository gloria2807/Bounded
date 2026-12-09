import {
  createPublicClient,
  createWalletClient,
  http,
  type Hex,
  type PublicClient,
  type WalletClient,
  type Account,
  type Chain,
  type Transport,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { Attribution } from "ox/erc8021";
import { CHAIN } from "@bounded/shared";
import { getEnv } from "./env";

export type Signer = WalletClient<Transport, Chain, Account>;
export type Role = "agent" | "operator" | "writer" | "customer";

/**
 * ERC-8021 Builder Code attribution, exactly as documented by Base:
 *   Attribution.toDataSuffix({ codes: [code] }) passed as the viem wallet client's `dataSuffix`.
 * Every Bounded-generated transaction from the server-side signers carries it. Without a
 * BUILDER_CODE we send no suffix rather than inventing one.
 */
export function builderDataSuffix(): Hex | undefined {
  const code = getEnv().BUILDER_CODE?.trim();
  if (!code) return undefined;
  return Attribution.toDataSuffix({ codes: [code] }) as Hex;
}

let _public: PublicClient | null = null;
export function publicClient(): PublicClient {
  if (!_public) {
    _public = createPublicClient({
      chain: CHAIN,
      transport: http(getEnv().BASE_SEPOLIA_RPC_URL, { retryCount: 2, timeout: 20_000 }),
      batch: { multicall: true },
    }) as PublicClient;
  }
  return _public;
}

const keyFor: Record<Role, keyof ReturnType<typeof getEnv>> = {
  agent: "AGENT_PRIVATE_KEY",
  operator: "DEPLOYER_PRIVATE_KEY",
  writer: "WRITER_PRIVATE_KEY",
  customer: "CUSTOMER_PRIVATE_KEY",
};

export class MissingKeyError extends Error {
  constructor(readonly role: Role) {
    super(`${keyFor[role]} is not set. Run "pnpm setup:wallets" and see docs/SETUP.md.`);
    this.name = "MissingKeyError";
  }
}

export function accountFor(role: Role): Account {
  const k = getEnv()[keyFor[role]] as Hex | undefined;
  if (!k) throw new MissingKeyError(role);
  return privateKeyToAccount(k);
}

export function hasKey(role: Role): boolean {
  return Boolean(getEnv()[keyFor[role]]);
}

const _wallets = new Map<Role, Signer>();
export function signer(role: Role): Signer {
  let w = _wallets.get(role);
  if (!w) {
    w = createWalletClient({
      account: accountFor(role),
      chain: CHAIN,
      transport: http(getEnv().BASE_SEPOLIA_RPC_URL, { retryCount: 2, timeout: 30_000 }),
      dataSuffix: builderDataSuffix(),
    }) as Signer;
    _wallets.set(role, w);
  }
  return w;
}
