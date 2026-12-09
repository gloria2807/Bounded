import { formatUsd, formatStock } from "./money";

/** Turn a decoded custom error from a Bounded contract into one plain-English sentence. */
export function explainRevert(name: string, args: readonly unknown[] = []): string {
  const a = args as unknown[];
  const usdArg = (i: number) => (typeof a[i] === "bigint" ? formatUsd(a[i] as bigint) : String(a[i]));
  const stockArg = (i: number) => (typeof a[i] === "bigint" ? formatStock(a[i] as bigint) : String(a[i]));
  const time = (i: number) =>
    typeof a[i] === "bigint" ? new Date(Number(a[i] as bigint) * 1000).toUTCString() : String(a[i]);
  switch (name) {
    case "ExceedsCreditLimit":
      return `Requested ${usdArg(0)}, but only ${usdArg(1)} of protected credit is available (limit ${usdArg(2)}).`;
    case "InsufficientLiquidity":
      return `Requested ${usdArg(0)}, but the lending pool only has ${usdArg(1)} available.`;
    case "NoValidProtection":
      return "There is no valid, funded, unexpired put protecting the collateral, so nothing can be borrowed.";
    case "ProtectionExpired":
      return "The protective put has expired, so it no longer protects anything.";
    case "LoanOutlivesProtection":
      return `The loan would mature at ${time(0)}, which is too close to the put expiry (${time(1)}). Loans must end at least ${String(Number(a[2] ?? 0) / 3600)} hours before protection ends.`;
    case "BorrowingIsPaused":
      return "New borrowing is paused. Only governance can resume it.";
    case "LoanInDefault":
      return "The loan is in default; no new borrowing until it is recovered.";
    case "MaturityInPast":
      return "The loan maturity must be in the future.";
    case "MaturityTooFar":
      return "The loan maturity is beyond the maximum loan duration.";
    case "MaturityMismatch":
      return "Additional draws must use the existing loan's maturity date.";
    case "NotAgent":
      return `Address ${String(a[0])} is not the authorised agent.`;
    case "MissingPermission":
      return "The agent does not hold the permission required for this action.";
    case "LimitExceeded":
      return `This would spend ${usdArg(0)}, above the agent's per-transaction limit of ${usdArg(1)}.`;
    case "InvestmentDestinationBlocked":
      return `The operating reserve cannot send money to ${String(a[0])}: it is an investment or collateral contract.`;
    case "PayeeNotApproved":
      return "That payee is not an approved operating-expense recipient.";
    case "CategoryNotApproved":
      return "That expense category is not approved.";
    case "ExpenseAboveCategoryLimit":
      return `Expense of ${usdArg(0)} is above the category cap of ${usdArg(1)}.`;
    case "PutExpired":
      return "The put has expired and can no longer be exercised.";
    case "WrongStatus":
      return "The put is not in a state that allows this action (it may already be exercised, released or cancelled).";
    case "NotHolder":
      return "Only the put holder can exercise it.";
    case "NotDesignatedBuyer":
      return "Only the buyer named by the writer can purchase this put.";
    case "InsufficientStock":
      return `Exercise needs ${stockArg(0)} NVDA-DEMO but only ${stockArg(1)} is available.`;
    case "UncoveredPut":
      return `The vault holds ${stockArg(1)} NVDA-DEMO but the put covers ${stockArg(0)}: protection must cover stock the vault actually holds.`;
    case "PutNotFullyCollateralised":
      return "The put is not fully collateralised and cannot be bought.";
    case "ProtectionAlreadyActive":
      return "A valid put is already protecting the vault.";
    case "CollateralLockedByDebt":
      return `Collateral cannot be withdrawn while ${usdArg(0)} of debt remains.`;
    case "AlreadyAllocated":
      return "This payment has already been allocated. Revenue cannot be allocated twice.";
    case "NothingToAllocate":
      return "The revenue splitter holds no unallocated revenue.";
    case "NotAllocator":
      return "Only the agent or governance can trigger revenue allocation.";
    case "InsufficientTreasuryFunds":
      return `The purchase costs ${usdArg(0)} but the treasury holds ${usdArg(1)}.`;
    case "InsufficientInventory":
      return "The test market does not have enough NVDA-DEMO inventory.";
    case "SlippageExceeded":
      return `The cost ${usdArg(0)} is above the maximum accepted ${usdArg(1)}.`;
    case "NoDebt":
      return "There is no outstanding debt.";
    case "NotDefaulted":
      return "Recovery is only possible after a loan has been marked as defaulted.";
    case "NotMatured":
      return "The loan has not reached maturity yet.";
    case "ERC20InsufficientBalance":
      return `Insufficient token balance: has ${usdArg(1)}, needs ${usdArg(2)}.`;
    case "ERC20InsufficientAllowance":
      return "Token allowance too low for this transfer.";
    case "OwnableUnauthorizedAccount":
      return "Only governance (the contract owner) can do this.";
    case "FaucetCooldown":
      return `Faucet already used. Try again after ${time(0)}.`;
    default:
      return `The contract rejected the transaction (${name}).`;
  }
}
