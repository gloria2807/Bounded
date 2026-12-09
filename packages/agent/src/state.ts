import type { Address, PublicClient } from "viem";
import {
  BoundedTestUSDAbi,
  MockStockTokenAbi,
  MockStockMarketAbi,
  AgentPolicyRegistryAbi,
  TreasuryVaultAbi,
  OperatingReserveAbi,
  CollateralisedPutAbi,
  ProtectedCreditVaultAbi,
  CreditPoolAbi,
  RevenueSplitterAbi,
  type Deployment,
} from "@bounded/shared";

export const PUT_STATUS = ["None", "Offered", "Active", "Exercised", "Released", "Cancelled"] as const;
export const LOAN_STATUS = ["None", "Active", "Repaid", "Defaulted", "Recovered"] as const;

export interface PutView {
  id: bigint;
  writer: Address;
  buyer: Address;
  holder: Address;
  quantity: bigint;
  strike: bigint;
  premium: bigint;
  collateral: bigint;
  expiry: bigint;
  status: (typeof PUT_STATUS)[number];
  validForVault: boolean;
}

export interface Acquisition {
  id: bigint;
  stockAmount: bigint;
  cost: bigint;
  price: bigint;
  timestamp: bigint;
  fromRevenue: boolean;
}

/** Everything the agent and UI need, read directly from Base Sepolia. Authoritative. */
export interface SystemState {
  readAt: string;
  blockNumber: bigint;
  blockTimestamp: bigint;
  usdSymbol: string;
  balances: {
    treasuryUsd: bigint;
    treasuryStock: bigint;
    reserveUsd: bigint;
    vaultUsd: bigint;
    vaultStock: bigint;
    poolUsd: bigint;
    splitterPending: bigint;
    marketInventory: bigint;
    writerUsd: bigint;
    writerStock: bigint;
    customerUsd: bigint;
    agentEth: bigint;
    operatorEth: bigint;
    writerEth: bigint;
    putLocked: bigint;
  };
  stock: {
    multiplier: bigint;
    vaultShareEquivalent: bigint;
    treasuryShareEquivalent: bigint;
    marketPrice: bigint;
  };
  policy: {
    agent: Address;
    permissions: bigint;
    borrowingPaused: boolean;
    limits: {
      maxStockPurchase: bigint;
      maxPutPremium: bigint;
      maxBorrowPerDraw: bigint;
      maxExpense: bigint;
      maxTreasuryTransfer: bigint;
    };
  };
  protection: {
    activePutId: bigint;
    lastExercisedPutId: bigint;
    putCount: bigint;
    activePut: PutView | null;
    latestPut: PutView | null;
    protectedValue: bigint;
    protectionExpiry: bigint;
  };
  credit: {
    debt: bigint;
    principal: bigint;
    interest: bigint;
    maturity: bigint;
    loanStatus: (typeof LOAN_STATUS)[number];
    totalBorrowed: bigint;
    totalRepaid: bigint;
    creditLimit: bigint;
    availableCredit: bigint;
    availableLiquidity: bigint;
    interestEarned: bigint;
    maxLtvBps: bigint;
    haircutBps: bigint;
    aprBps: bigint;
    maturityBuffer: bigint;
    maxLoanDuration: bigint;
  };
  revenue: {
    totalAllocated: bigint;
    totalToReserve: bigint;
    totalToRepayment: bigint;
    totalToTreasury: bigint;
    allocationCount: bigint;
    reserveBps: bigint;
    repaymentBps: bigint;
  };
  treasury: {
    totalUsdReceived: bigint;
    totalStockAcquired: bigint;
    totalCostBasis: bigint;
    acquisitions: Acquisition[];
    investBps: bigint;
    revenueToInvest: bigint;
    totalRevenueReceived: bigint;
    totalRevenueInvested: bigint;
  };
  reserve: { totalReceived: bigint; totalSpent: bigint; expenseCount: bigint };
}

type PutTuple = {
  writer: Address;
  buyer: Address;
  holder: Address;
  quantity: bigint;
  strike: bigint;
  premium: bigint;
  collateral: bigint;
  expiry: bigint;
  status: number;
};

export async function readSystemState(client: PublicClient, d: Deployment): Promise<SystemState> {
  const c = d.contracts;
  const r = d.roles;
  const usd = { address: c.USD, abi: BoundedTestUSDAbi } as const;
  const stock = { address: c.MockStockToken, abi: MockStockTokenAbi } as const;
  const reg = { address: c.AgentPolicyRegistry, abi: AgentPolicyRegistryAbi } as const;
  const vault = { address: c.ProtectedCreditVault, abi: ProtectedCreditVaultAbi } as const;
  const pool = { address: c.CreditPool, abi: CreditPoolAbi } as const;
  const puts = { address: c.CollateralisedPut, abi: CollateralisedPutAbi } as const;
  const split = { address: c.RevenueSplitter, abi: RevenueSplitterAbi } as const;
  const tre = { address: c.TreasuryVault, abi: TreasuryVaultAbi } as const;
  const res = { address: c.OperatingReserve, abi: OperatingReserveAbi } as const;

  const block = await client.getBlock();
  const bal = (who: Address) => ({ ...usd, functionName: "balanceOf", args: [who] }) as const;
  const sbal = (who: Address) => ({ ...stock, functionName: "balanceOf", args: [who] }) as const;

  const results = await client.multicall({
    allowFailure: false,
    blockNumber: block.number,
    contracts: [
      { ...usd, functionName: "symbol" }, // 0
      bal(c.TreasuryVault),
      sbal(c.TreasuryVault),
      bal(c.OperatingReserve),
      bal(c.ProtectedCreditVault),
      sbal(c.ProtectedCreditVault), // 5
      bal(c.CreditPool),
      bal(c.RevenueSplitter),
      sbal(c.MockStockMarket),
      bal(r.writer),
      sbal(r.writer), // 10
      bal(r.customer),
      { ...stock, functionName: "multiplier" },
      { ...stock, functionName: "balanceOfUI", args: [c.ProtectedCreditVault] },
      { ...stock, functionName: "balanceOfUI", args: [c.TreasuryVault] },
      { address: c.MockStockMarket, abi: MockStockMarketAbi, functionName: "price" }, // 15
      { ...reg, functionName: "agent" },
      { ...reg, functionName: "agentPermissions" },
      { ...reg, functionName: "borrowingPaused" },
      { ...reg, functionName: "limits" },
      { ...vault, functionName: "activePutId" }, // 20
      { ...vault, functionName: "lastExercisedPutId" },
      { ...puts, functionName: "putCount" },
      { ...vault, functionName: "protectedValue" },
      { ...vault, functionName: "protectionExpiry" },
      { ...pool, functionName: "getLoan", args: [c.ProtectedCreditVault] }, // 25
      { ...pool, functionName: "creditLimit", args: [c.ProtectedCreditVault] },
      { ...pool, functionName: "availableCredit", args: [c.ProtectedCreditVault] },
      { ...pool, functionName: "availableLiquidity" },
      { ...pool, functionName: "interestEarned" },
      { ...pool, functionName: "params" }, // 30
      { ...split, functionName: "totalAllocated" },
      { ...split, functionName: "totalToReserve" },
      { ...split, functionName: "totalToRepayment" },
      { ...split, functionName: "totalToTreasury" },
      { ...split, functionName: "allocationCount" }, // 35
      { ...split, functionName: "reserveBps" },
      { ...split, functionName: "repaymentBps" },
      { ...tre, functionName: "totalUsdReceived" },
      { ...tre, functionName: "totalStockAcquired" },
      { ...tre, functionName: "totalCostBasis" }, // 40
      { ...tre, functionName: "acquisitionCount" },
      { ...res, functionName: "totalReceived" },
      { ...res, functionName: "totalSpent" },
      { ...res, functionName: "expenseCount" },
      { ...pool, functionName: "debtOf", args: [c.ProtectedCreditVault] }, // 45
      { ...puts, functionName: "totalLocked" },
      { ...tre, functionName: "investBps" }, // 47
      { ...tre, functionName: "revenueToInvest" },
      { ...tre, functionName: "totalRevenueReceived" },
      { ...tre, functionName: "totalRevenueInvested" }, // 50
    ],
  });

  const x = results as unknown[];
  const big = (i: number) => x[i] as bigint;
  const [agentEth, operatorEth, writerEth] = await Promise.all([
    client.getBalance({ address: r.agent, blockNumber: block.number }),
    client.getBalance({ address: r.owner, blockNumber: block.number }),
    client.getBalance({ address: r.writer, blockNumber: block.number }),
  ]);

  const activePutId = big(20);
  const putCount = big(22);
  const readPut = async (id: bigint): Promise<PutView | null> => {
    if (id === 0n) return null;
    const [p, valid] = await Promise.all([
      client.readContract({ ...puts, functionName: "getPut", args: [id], blockNumber: block.number }) as Promise<PutTuple>,
      client.readContract({
        ...puts,
        functionName: "isValidProtection",
        args: [id, c.ProtectedCreditVault],
        blockNumber: block.number,
      }) as Promise<boolean>,
    ]);
    return {
      id,
      writer: p.writer,
      buyer: p.buyer,
      holder: p.holder,
      quantity: p.quantity,
      strike: p.strike,
      premium: p.premium,
      collateral: p.collateral,
      expiry: BigInt(p.expiry),
      status: PUT_STATUS[p.status] ?? "None",
      validForVault: valid,
    };
  };
  const [activePut, latestPut] = await Promise.all([readPut(activePutId), readPut(putCount)]);

  const acqCount = big(41);
  const acqIds: bigint[] = [];
  for (let i = acqCount > 10n ? acqCount - 10n : 0n; i < acqCount; i++) acqIds.push(i);
  const acquisitions = (
    await Promise.all(
      acqIds.map((id) =>
        client.readContract({ ...tre, functionName: "acquisition", args: [id], blockNumber: block.number }),
      ),
    )
  ).map((a, k) => {
    const v = a as { stockAmount: bigint; cost: bigint; price: bigint; timestamp: bigint | number; fromRevenue: boolean };
    return { id: acqIds[k] as bigint, stockAmount: v.stockAmount, cost: v.cost, price: v.price, timestamp: BigInt(v.timestamp), fromRevenue: v.fromRevenue };
  });

  const limits = x[19] as SystemState["policy"]["limits"];
  const loan = x[25] as {
    principal: bigint;
    interest: bigint;
    maturity: bigint | number;
    status: number;
    totalBorrowed: bigint;
    totalRepaid: bigint;
  };
  const params = x[30] as readonly [number, number, number, number, number];

  return {
    readAt: new Date().toISOString(),
    blockNumber: block.number,
    blockTimestamp: block.timestamp,
    usdSymbol: x[0] as string,
    balances: {
      treasuryUsd: big(1),
      treasuryStock: big(2),
      reserveUsd: big(3),
      vaultUsd: big(4),
      vaultStock: big(5),
      poolUsd: big(6),
      splitterPending: big(7),
      marketInventory: big(8),
      writerUsd: big(9),
      writerStock: big(10),
      customerUsd: big(11),
      agentEth,
      operatorEth,
      writerEth,
      putLocked: big(46),
    },
    stock: {
      multiplier: big(12),
      vaultShareEquivalent: big(13),
      treasuryShareEquivalent: big(14),
      marketPrice: big(15),
    },
    policy: {
      agent: x[16] as Address,
      permissions: big(17),
      borrowingPaused: x[18] as boolean,
      limits: {
        maxStockPurchase: limits.maxStockPurchase,
        maxPutPremium: limits.maxPutPremium,
        maxBorrowPerDraw: limits.maxBorrowPerDraw,
        maxExpense: limits.maxExpense,
        maxTreasuryTransfer: limits.maxTreasuryTransfer,
      },
    },
    protection: {
      activePutId,
      lastExercisedPutId: big(21),
      putCount,
      activePut,
      latestPut,
      protectedValue: big(23),
      protectionExpiry: BigInt(x[24] as bigint | number),
    },
    credit: {
      debt: big(45),
      principal: loan.principal,
      interest: loan.interest,
      maturity: BigInt(loan.maturity),
      loanStatus: LOAN_STATUS[loan.status] ?? "None",
      totalBorrowed: loan.totalBorrowed,
      totalRepaid: loan.totalRepaid,
      creditLimit: big(26),
      availableCredit: big(27),
      availableLiquidity: big(28),
      interestEarned: big(29),
      maxLtvBps: BigInt(params[0]),
      haircutBps: BigInt(params[1]),
      aprBps: BigInt(params[2]),
      maturityBuffer: BigInt(params[3]),
      maxLoanDuration: BigInt(params[4]),
    },
    revenue: {
      totalAllocated: big(31),
      totalToReserve: big(32),
      totalToRepayment: big(33),
      totalToTreasury: big(34),
      allocationCount: big(35),
      reserveBps: BigInt(x[36] as number),
      repaymentBps: BigInt(x[37] as number),
    },
    treasury: {
      totalUsdReceived: big(38),
      totalStockAcquired: big(39),
      totalCostBasis: big(40),
      acquisitions,
      investBps: BigInt(x[47] as number),
      revenueToInvest: big(48),
      totalRevenueReceived: big(49),
      totalRevenueInvested: big(50),
    },
    reserve: { totalReceived: big(42), totalSpent: big(43), expenseCount: big(44) },
  };
}

/** JSON-safe clone: bigint -> decimal string. The UI converts back with BigInt(). */
export function serialize<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}
