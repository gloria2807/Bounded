import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { DEFAULT_RPC, parseDeployment, type Deployment } from "@bounded/shared";

/** Walk up from cwd to the monorepo root (the folder holding pnpm-workspace.yaml). */
export function repoRoot(): string {
  if (process.env.BOUNDED_ROOT) return resolve(process.env.BOUNDED_ROOT);
  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return process.cwd();
}

/** Minimal .env loader (repo root .env), so the Next app and scripts share one file. Never logs values. */
let loaded = false;
export function loadEnvFile(): void {
  if (loaded) return;
  loaded = true;
  const p = join(repoRoot(), ".env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || !m[1]) continue;
    let v = m[2] ?? "";
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const pk = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, "must be a 0x-prefixed 32-byte hex private key")
  .optional()
  .or(z.literal("").transform(() => undefined));

const EnvSchema = z.object({
  BASE_SEPOLIA_RPC_URL: z.string().url().default(DEFAULT_RPC),
  DEPLOYER_PRIVATE_KEY: pk,
  AGENT_PRIVATE_KEY: pk,
  WRITER_PRIVATE_KEY: pk,
  CUSTOMER_PRIVATE_KEY: pk,
  BUILDER_CODE: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-flash-latest"),
  RESEARCH_PROVIDER: z.enum(["auto", "gemini", "anthropic", "fixture"]).default("auto"),
  X402_FACILITATOR_URL: z.string().url().default("https://x402.org/facilitator"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  NAV_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(26 * 3600),
  ENABLE_DEMO_ADMIN: z.enum(["true", "false"]).default("true"),
});
export type Env = z.infer<typeof EnvSchema>;

export function getEnv(): Env {
  loadEnvFile();
  const r = EnvSchema.safeParse(process.env);
  if (!r.success) {
    const issues = r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return r.data;
}

export function deploymentPath(chainId = 84532): string {
  return join(repoRoot(), "deployments", `${chainId}.json`);
}

/** Returns null (never a made-up address) when contracts have not been deployed yet. */
export function loadDeployment(chainId = 84532): Deployment | null {
  const p = deploymentPath(chainId);
  if (!existsSync(p)) return null;
  try {
    return parseDeployment(JSON.parse(readFileSync(p, "utf8")));
  } catch {
    return null;
  }
}

export function dataDir(): string {
  return join(repoRoot(), ".data");
}
