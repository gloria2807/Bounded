import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { dataDir } from "./env";

/**
 * The agent journal is OFFCHAIN context (what the agent researched and decided). It is never the
 * authority on what happened: every `blockchain` entry carries a tx hash whose receipt was read
 * from Base Sepolia, and the UI links it to BaseScan. Statuses only become "confirmed" after a
 * successful receipt.
 */
export type EntryKind =
  | "x402-payment"
  | "allocation"
  | "research"
  | "stock-purchase"
  | "move-to-vault"
  | "put-written"
  | "put-purchase"
  | "borrow"
  | "repay"
  | "pause"
  | "exercise"
  | "expense"
  | "rejected"
  | "stress-event"
  | "assessment"
  | "reset"
  | "funding"
  | "revenue-investment"
  | "working-capital"
  | "governance";

export type EntryStatus = "pending" | "confirmed" | "reverted" | "failed" | "blocked-before-submit" | "info";

export interface TxRecord {
  hash: `0x${string}`;
  from: string;
  to: string | null;
  function: string;
  status: "success" | "reverted" | "pending";
  blockNumber?: string;
  gasUsed?: string;
  builderCodeAttached: boolean;
}

export interface JournalEntry {
  id: string;
  at: string;
  kind: EntryKind;
  status: EntryStatus;
  title: string;
  research?: string;
  decision?: string;
  blockchain?: string;
  txs: TxRecord[];
  simulated?: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

const file = () => join(dataDir(), "journal.json");

export function readJournal(): JournalEntry[] {
  try {
    if (!existsSync(file())) return [];
    return JSON.parse(readFileSync(file(), "utf8")) as JournalEntry[];
  } catch {
    return [];
  }
}

function write(entries: JournalEntry[]) {
  mkdirSync(dataDir(), { recursive: true });
  const tmp = `${file()}.tmp`;
  writeFileSync(tmp, JSON.stringify(entries.slice(-500), null, 2));
  renameSync(tmp, file());
}

export function addEntry(e: Omit<JournalEntry, "id" | "at" | "txs"> & { txs?: TxRecord[] }): JournalEntry {
  const entry: JournalEntry = { id: randomUUID(), at: new Date().toISOString(), txs: [], ...e };
  const all = readJournal();
  all.push(entry);
  write(all);
  return entry;
}

export function updateEntry(id: string, patch: Partial<JournalEntry>): JournalEntry | null {
  const all = readJournal();
  const i = all.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const merged = { ...all[i], ...patch } as JournalEntry;
  all[i] = merged;
  write(all);
  return merged;
}

export function clearJournal(): void {
  write([]);
}

// ------------------------------------------------------------------ research reports + payments
export function saveJson(sub: string, id: string, value: unknown): void {
  const dir = join(dataDir(), sub);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.json`), JSON.stringify(value, null, 2));
}

export function loadJson<T>(sub: string, id: string): T | null {
  const p = join(dataDir(), sub, `${id.replace(/[^a-zA-Z0-9_-]/g, "")}.json`);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf8")) as T;
}

export function listJson<T>(sub: string): T[] {
  const dir = join(dataDir(), sub);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as T);
}
