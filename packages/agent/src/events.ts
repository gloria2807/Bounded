import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient, decodeEventLog, http, type Abi, type Address, type Log, type PublicClient } from "viem";
import {
  BoundedTestUSDAbi,
  MockStockMarketAbi,
  AgentPolicyRegistryAbi,
  TreasuryVaultAbi,
  OperatingReserveAbi,
  CollateralisedPutAbi,
  ProtectedCreditVaultAbi,
  CreditPoolAbi,
  RevenueSplitterAbi,
  CHAIN,
  type ContractName,
  type Deployment,
} from "@bounded/shared";
import { requireDeployment } from "./actions";
import { dataDir } from "./env";

export interface ChainEvent {
  blockNumber: string;
  timestamp: string | null;
  txHash: string;
  logIndex: number;
  contract: ContractName;
  event: string;
  args: Record<string, string>;
}

const ABIS: Partial<Record<ContractName, Abi>> = {
  RevenueSplitter: RevenueSplitterAbi as Abi,
  OperatingReserve: OperatingReserveAbi as Abi,
  TreasuryVault: TreasuryVaultAbi as Abi,
  MockStockMarket: MockStockMarketAbi as Abi,
  CollateralisedPut: CollateralisedPutAbi as Abi,
  ProtectedCreditVault: ProtectedCreditVaultAbi as Abi,
  CreditPool: CreditPoolAbi as Abi,
  AgentPolicyRegistry: AgentPolicyRegistryAbi as Abi,
};

/** USD token transfers into the RevenueSplitter are x402 settlements (or direct payments). */
const USD_ABI = BoundedTestUSDAbi as Abi;
const TRANSFER_EVENT = {
  type: "event",
  name: "Transfer",
  inputs: [
    { type: "address", name: "from", indexed: true },
    { type: "address", name: "to", indexed: true },
    { type: "uint256", name: "value", indexed: false },
  ],
} as const;

/**
 * Log queries use their own RPC: the public sepolia.base.org endpoint only allows 200-block
 * eth_getLogs ranges, while e.g. PublicNode allows 50,000. Override with BASE_SEPOLIA_LOGS_RPC_URL.
 */
let _logsClient: PublicClient | null = null;
function logsClient(): PublicClient {
  if (!_logsClient) {
    const url = process.env.BASE_SEPOLIA_LOGS_RPC_URL || "https://base-sepolia-rpc.publicnode.com";
    _logsClient = createPublicClient({ chain: CHAIN, transport: http(url, { retryCount: 2, timeout: 30_000 }) }) as PublicClient;
  }
  return _logsClient;
}

interface Store {
  key: string;
  scannedTo: string;
  events: ChainEvent[];
}

const storePath = () => join(dataDir(), "events.json");
const storeKey = (d: Deployment) => `${d.chainId}:${d.contracts.RevenueSplitter.toLowerCase()}`;

function loadStore(d: Deployment): Store {
  try {
    if (existsSync(storePath())) {
      const s = JSON.parse(readFileSync(storePath(), "utf8")) as Store;
      if (s.key === storeKey(d)) return s;
    }
  } catch {
    /* rebuild */
  }
  return { key: storeKey(d), scannedTo: String(d.deployedAtBlock - 1), events: [] };
}

function saveStore(s: Store) {
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(storePath(), JSON.stringify(s));
}

let chunkSize = 45_000n;
let inflight: Promise<ChainEvent[]> | null = null;
let lastRun = 0;
let lastResult: ChainEvent[] = [];

/**
 * Read and decode every Bounded contract event directly from Base Sepolia logs. This is the
 * authoritative activity feed: it only contains things that actually happened onchain.
 * Scanned ranges are cached in .data/events.json, so each refresh only reads new blocks.
 */
export function readChainEvents(): Promise<ChainEvent[]> {
  if (Date.now() - lastRun < 8_000 && lastResult.length) return Promise.resolve(lastResult);
  if (!inflight) {
    inflight = scan()
      .then((r) => {
        lastRun = Date.now();
        lastResult = r;
        return r;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

async function getLogsAdaptive(pc: PublicClient, params: Parameters<PublicClient["getLogs"]>[0] & { fromBlock: bigint; toBlock: bigint }): Promise<Log[]> {
  try {
    return (await pc.getLogs(params as never)) as Log[];
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const span = params.toBlock - params.fromBlock + 1n;
    if (/range|limit|413|too many|exceed/i.test(msg) && span > 100n) {
      const mid = params.fromBlock + span / 2n;
      chunkSize = span / 2n > 100n ? span / 2n : 100n;
      const a = await getLogsAdaptive(pc, { ...params, toBlock: mid - 1n });
      const b = await getLogsAdaptive(pc, { ...params, fromBlock: mid });
      return [...a, ...b];
    }
    throw e;
  }
}

async function scan(): Promise<ChainEvent[]> {
  const d = requireDeployment();
  const pc = logsClient();
  const store = loadStore(d);
  const latest = await pc.getBlockNumber();
  const byAddress = new Map<string, ContractName>();
  for (const [name, addr] of Object.entries(d.contracts)) byAddress.set((addr as Address).toLowerCase(), name as ContractName);
  const addresses = Object.entries(d.contracts)
    .filter(([n]) => n in ABIS)
    .map(([, a]) => a as Address);

  const fresh: ChainEvent[] = [];
  for (let from = BigInt(store.scannedTo) + 1n; from <= latest; ) {
    const to = from + chunkSize - 1n > latest ? latest : from + chunkSize - 1n;
    const logs = [
      ...(await getLogsAdaptive(pc, { address: addresses, fromBlock: from, toBlock: to })),
      ...(await getLogsAdaptive(pc, { address: d.contracts.USD, event: TRANSFER_EVENT, args: { to: d.contracts.RevenueSplitter }, fromBlock: from, toBlock: to })),
    ];
    fresh.push(...decode(logs, byAddress, d));
    store.scannedTo = to.toString();
    from = to + 1n;
  }

  // Timestamps for new events only.
  const blocks = [...new Set(fresh.map((e) => e.blockNumber))];
  const times = new Map<string, string>();
  await Promise.all(
    blocks.map(async (b) => {
      try {
        const blk = await pc.getBlock({ blockNumber: BigInt(b) });
        times.set(b, new Date(Number(blk.timestamp) * 1000).toISOString());
      } catch {
        /* leave null */
      }
    }),
  );
  for (const e of fresh) e.timestamp = times.get(e.blockNumber) ?? null;

  const seen = new Set(store.events.map((e) => `${e.txHash}:${e.logIndex}`));
  for (const e of fresh) if (!seen.has(`${e.txHash}:${e.logIndex}`)) store.events.push(e);
  store.events.sort((a, b) => (BigInt(b.blockNumber) === BigInt(a.blockNumber) ? b.logIndex - a.logIndex : BigInt(b.blockNumber) > BigInt(a.blockNumber) ? 1 : -1));
  store.events = store.events.slice(0, 500);
  saveStore(store);
  return store.events.slice(0, 200);
}

function decode(logs: Log[], byAddress: Map<string, ContractName>, d: Deployment): ChainEvent[] {
  const out: ChainEvent[] = [];
  for (const l of logs) {
    const name = byAddress.get(l.address.toLowerCase());
    if (!name) continue;
    const abi = name === "USD" ? USD_ABI : ABIS[name];
    if (!abi) continue;
    try {
      const ev = decodeEventLog({ abi, data: l.data, topics: l.topics });
      const args: Record<string, string> = {};
      for (const [k, v] of Object.entries((ev.args ?? {}) as Record<string, unknown>)) {
        args[k] = typeof v === "object" && v !== null ? JSON.stringify(v, (_x, y) => (typeof y === "bigint" ? y.toString() : y)) : String(v);
      }
      const evName = String(ev.eventName);
      if (name === "USD" && (evName !== "Transfer" || args.to?.toLowerCase() !== d.contracts.RevenueSplitter.toLowerCase())) continue;
      out.push({
        blockNumber: (l.blockNumber ?? 0n).toString(),
        timestamp: null,
        txHash: l.transactionHash ?? "",
        logIndex: l.logIndex ?? 0,
        contract: name,
        event: name === "USD" ? "RevenueReceived" : evName,
        args,
      });
    } catch {
      /* not one of ours */
    }
  }
  return out;
}


