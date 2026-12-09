/** Top up the agent and writer with a little Base Sepolia ETH from the operator wallet. */
import { formatEther, parseEther } from "viem";
import { accountFor, publicClient, signer } from "@bounded/agent";

for (const [role, amount] of [["agent", "0.0006"], ["writer", "0.0003"]] as const) {
  const to = accountFor(role).address;
  const before = await publicClient().getBalance({ address: to });
  if (before >= parseEther(amount)) {
    console.log(`${role}: ${formatEther(before)} ETH, no top-up needed`);
    continue;
  }
  const hash = await signer("operator").sendTransaction({ to, value: parseEther(amount) });
  const rc = await publicClient().waitForTransactionReceipt({ hash });
  console.log(`${role}: sent ${amount} ETH (${rc.status}) https://sepolia.basescan.org/tx/${hash}`);
}
