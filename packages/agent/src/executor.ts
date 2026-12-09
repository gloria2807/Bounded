import {
  BaseError,
  ContractFunctionRevertedError,
  decodeErrorResult,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { explainRevert, BoundedTestUSDAbi, MockStockTokenAbi, MockStockMarketAbi, AgentPolicyRegistryAbi,
  TreasuryVaultAbi, OperatingReserveAbi, CollateralisedPutAbi, ProtectedCreditVaultAbi, CreditPoolAbi,
  RevenueSplitterAbi } from "@bounded/shared";
import { publicClient, signer, builderDataSuffix, type Role } from "./clients";
import type { TxRecord } from "./journal";

/** Union of every Bounded ABI, so a revert bubbling through nested calls can still be decoded. */
const ALL_ERRORS = [
  ...BoundedTestUSDAbi, ...MockStockTokenAbi, ...MockStockMarketAbi, ...AgentPolicyRegistryAbi, ...TreasuryVaultAbi,
  ...OperatingReserveAbi, ...CollateralisedPutAbi, ...ProtectedCreditVaultAbi, ...CreditPoolAbi, ...RevenueSplitterAbi,
].filter((x) => x.type === "error") as Abi;

export interface DecodedRevert {
  name: string;
  args: readonly unknown[];
  explanation: string;
}

export function decodeRevert(err: unknown): DecodedRevert | null {
  if (!(err instanceof BaseError)) return null;
  const reverted = err.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
  if (reverted?.data?.errorName) {
    const args = (reverted.data.args ?? []) as readonly unknown[];
    return { name: reverted.data.errorName, args, explanation: explainRevert(reverted.data.errorName, args) };
  }
  const raw = (reverted?.raw ?? (err as { data?: Hex }).data) as Hex | undefined;
  if (raw && raw.length >= 10) {
    try {
      const d = decodeErrorResult({ abi: ALL_ERRORS, data: raw });
      const args = (d.args ?? []) as readonly unknown[];
      return { name: d.errorName, args, explanation: explainRevert(d.errorName, args) };
    } catch {
      /* fall through */
    }
  }
  return null;
}

export class ExecutionError extends Error {
  constructor(
    message: string,
    readonly stage: "simulate" | "submit" | "receipt",
    readonly revert: DecodedRevert | null,
    readonly tx?: TxRecord,
  ) {
    super(message);
    this.name = "ExecutionError";
  }
}

export interface WriteRequest {
  role: Role;
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
}

/**
 * Execute one contract write the way the agent must:
 *   simulate against current state (permissions, balances, limits, expiry are checked by the
 *   contract itself) -> estimate gas -> submit -> wait for confirmation -> return the receipt.
 * Reading state before and after is the caller's job (see actions.ts) so it can be recorded.
 * Nothing is reported as successful until the receipt says so.
 */
export async function executeWrite(req: WriteRequest): Promise<TxRecord> {
  const pc = publicClient();
  const wallet = signer(req.role);
  const account = wallet.account;

  let request;
  try {
    const sim = await pc.simulateContract({
      account,
      address: req.address,
      abi: req.abi,
      functionName: req.functionName,
      args: req.args ?? [],
    } as never);
    request = (sim as { request: unknown }).request;
  } catch (e) {
    const revert = decodeRevert(e);
    const msg = revert?.explanation ?? (e instanceof BaseError ? e.shortMessage : String(e));
    throw new ExecutionError(msg, "simulate", revert);
  }

  let gas: bigint;
  try {
    gas = await pc.estimateContractGas({
      account,
      address: req.address,
      abi: req.abi,
      functionName: req.functionName,
      args: req.args ?? [],
    } as never);
  } catch (e) {
    const revert = decodeRevert(e);
    throw new ExecutionError(revert?.explanation ?? "Gas estimation failed", "simulate", revert);
  }

  let hash: Hex;
  try {
    hash = await wallet.writeContract({ ...(request as object), gas: (gas * 12n) / 10n } as never);
  } catch (e) {
    throw new ExecutionError(e instanceof BaseError ? e.shortMessage : String(e), "submit", decodeRevert(e));
  }
  return waitFor(hash, req, account.address);
}

/**
 * Deliberately submit a transaction the agent expects to be rejected, with a fixed gas limit so
 * the wallet does not refuse it locally. This puts the contract's refusal ON CHAIN as a reverted
 * transaction anyone can inspect on BaseScan. Used only for the "prove the limits" demo actions.
 */
export async function submitExpectingRevert(req: WriteRequest, gasLimit = 400_000n): Promise<{ tx: TxRecord; revert: DecodedRevert | null }> {
  const pc = publicClient();
  const wallet = signer(req.role);
  let revert: DecodedRevert | null = null;
  try {
    await pc.simulateContract({
      account: wallet.account,
      address: req.address,
      abi: req.abi,
      functionName: req.functionName,
      args: req.args ?? [],
    } as never);
  } catch (e) {
    revert = decodeRevert(e);
  }
  const hash = await wallet.writeContract({
    address: req.address,
    abi: req.abi,
    functionName: req.functionName,
    args: req.args ?? [],
    gas: gasLimit,
  } as never);
  const tx = await waitFor(hash, req, wallet.account.address, true);
  return { tx, revert };
}

async function waitFor(hash: Hex, req: WriteRequest, from: Address, allowRevert = false): Promise<TxRecord> {
  const receipt = await publicClient().waitForTransactionReceipt({ hash, timeout: 120_000, confirmations: 1 });
  const tx: TxRecord = {
    hash,
    from,
    to: req.address,
    function: req.functionName,
    status: receipt.status,
    blockNumber: receipt.blockNumber.toString(),
    gasUsed: receipt.gasUsed.toString(),
    builderCodeAttached: Boolean(builderDataSuffix()),
  };
  if (receipt.status !== "success" && !allowRevert) {
    throw new ExecutionError(`Transaction ${hash} reverted onchain`, "receipt", null, tx);
  }
  return tx;
}
