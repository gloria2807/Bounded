import { createPublicClient, http, isAddress, type Address, type PublicClient } from "viem";
import { base } from "viem/chains";
import { officialUniverse, stockService } from "@bounded/agent";
import { readB20Position } from "@bounded/shared";
import { json, errorJson } from "@/lib/server";

export const dynamic = "force-dynamic";

const ZERO = "0x0000000000000000000000000000000000000000" as Address;

/**
 * Detail for one official asset: the API record (by contract address), the prospectus link, and a
 * live onchain B20 read on Base MAINNET (read-only) so the multiplier comes from the contract.
 * Pass ?holder=0x... to read that wallet's raw and share-equivalent balance via balanceOfUI.
 */
export async function GET(req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  if (!isAddress(address)) return errorJson(new Error("Invalid contract address"), 400);
  const holderParam = new URL(req.url).searchParams.get("holder");
  const holder = holderParam && isAddress(holderParam) ? (holderParam as Address) : ZERO;
  const u = await officialUniverse();
  const asset = u.data?.assets.find((a) => a.contractAddress.toLowerCase() === address.toLowerCase()) ?? null;
  let onchain = null;
  let onchainError: string | null = null;
  try {
    const client = createPublicClient({ chain: base, transport: http(process.env.BASE_MAINNET_RPC_URL || "https://mainnet.base.org", { timeout: 12_000 }) }) as PublicClient;
    onchain = await readB20Position(client, address as Address, holder);
  } catch (e) {
    onchainError = e instanceof Error ? e.message : String(e);
  }
  return json({
    asset,
    apiError: u.error,
    prospectusUrl: asset?.symbol ? stockService().prospectusUrl(asset.symbol) : null,
    onchain,
    onchainChain: "Base mainnet (read-only)",
    holder: holder === ZERO ? null : holder,
    onchainError,
  });
}
