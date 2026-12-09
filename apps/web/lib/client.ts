"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { JournalEntry } from "@bounded/agent/journal";

/** Serialized bigint helpers. The API sends every bigint as a decimal string. */
export const B = (v: unknown): bigint => {
  if (typeof v === "bigint") return v;
  if (typeof v === "string" && /^-?\d+$/.test(v)) return BigInt(v);
  if (typeof v === "number" && Number.isInteger(v)) return BigInt(v);
  return 0n;
};

// Loose shapes of what /api/state returns (bigints as strings).
type Str<T> = T extends bigint ? string : T extends (infer U)[] ? Str<U>[] : T extends object ? { [K in keyof T]: Str<T[K]> } : T;
export type SystemStateJson = Str<import("@bounded/agent/state").SystemState>;
export type DeploymentJson = import("@bounded/shared").Deployment;

export interface StatePayload {
  deployed: boolean;
  deployment: DeploymentJson | null;
  state: SystemStateJson | null;
  error: string | null;
  config: {
    researchMode: "live" | "fixture";
    model: string;
    builderCode: string | null;
    builderSuffix: `0x${string}` | null;
    facilitator: string;
    rpc: string;
    keys: { agent: string | null; operator: string | null; writer: string | null; customer: string | null };
    demoAdmin: boolean;
    price: { label: string; units: string } | null;
  };
  progress: {
    current: number;
    steps: { n: number; key: string; title: string; complete: boolean; entries: JournalEntry[] }[];
    run: JournalEntry[];
  };
}

export function useSystem() {
  return useQuery<StatePayload>({
    queryKey: ["state"],
    queryFn: async () => {
      const r = await fetch("/api/state", { cache: "no-store" });
      if (!r.ok) throw new Error(`State request failed (HTTP ${r.status})`);
      return r.json();
    },
    refetchInterval: 8_000,
  });
}

export interface ActivityPayload {
  events: {
    blockNumber: string;
    timestamp: string | null;
    txHash: string;
    logIndex: number;
    contract: string;
    event: string;
    args: Record<string, string>;
  }[];
  journal: JournalEntry[];
  eventsError: string | null;
}

export function useActivity() {
  return useQuery<ActivityPayload>({
    queryKey: ["activity"],
    queryFn: async () => (await fetch("/api/activity", { cache: "no-store" })).json(),
    refetchInterval: 12_000,
  });
}

export async function postJson<T = unknown>(url: string, body: unknown = {}): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok && !(data as { entry?: unknown }).entry) throw new Error(data.error ?? `Request failed (HTTP ${r.status})`);
  return data;
}

/** Run an agent action and refresh everything after it settles. */
export function useAgentAction(action: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ["agent", action],
    mutationFn: (body: Record<string, string> = {}) => postJson<{ entry: JournalEntry; report?: unknown }>(`/api/agent/${action}`, body),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["state"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
      qc.invalidateQueries({ queryKey: ["reports"] });
    },
  });
}
