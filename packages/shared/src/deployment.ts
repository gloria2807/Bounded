import { z } from "zod";
import type { Address } from "viem";

const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform((s) => s as Address);

export const DeploymentSchema = z.object({
  chainId: z.number(),
  deployedAtBlock: z.number(),
  deployedAt: z.number(),
  usdMode: z.enum(["mock-tusd", "external"]),
  roles: z.object({ owner: addr, agent: addr, writer: addr, customer: addr, computeVendor: addr.optional() }),
  contracts: z.object({
    USD: addr,
    MockStockToken: addr,
    MockStockMarket: addr,
    AgentPolicyRegistry: addr,
    TreasuryVault: addr,
    OperatingReserve: addr,
    CollateralisedPut: addr,
    ProtectedCreditVault: addr,
    CreditPool: addr,
    RevenueSplitter: addr,
  }),
});
export type Deployment = z.infer<typeof DeploymentSchema>;
export type ContractName = keyof Deployment["contracts"];

export const CONTRACT_NAMES: ContractName[] = [
  "RevenueSplitter",
  "OperatingReserve",
  "TreasuryVault",
  "MockStockToken",
  "MockStockMarket",
  "CollateralisedPut",
  "ProtectedCreditVault",
  "CreditPool",
  "AgentPolicyRegistry",
  "USD",
];

export const CONTRACT_DESCRIPTIONS: Record<ContractName, string> = {
  RevenueSplitter: "Receives x402 payments, splits them",
  OperatingReserve: "Approved expenses only",
  TreasuryVault: "Investable cash and stock",
  MockStockToken: "NVDA-DEMO testnet mock",
  MockStockMarket: "Fixed-price test market",
  CollateralisedPut: "Fully funded puts",
  ProtectedCreditVault: "Protected stock + put; the borrower",
  CreditPool: "Lends against protected value",
  AgentPolicyRegistry: "Agent permissions and limits",
  USD: "Settlement token",
};

/** Load the manifest written by contracts/script/Deploy.s.sol. Returns null when not deployed yet. */
export function parseDeployment(json: unknown): Deployment | null {
  const r = DeploymentSchema.safeParse(json);
  return r.success ? r.data : null;
}
