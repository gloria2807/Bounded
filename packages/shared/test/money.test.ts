import { describe, expect, it } from "vitest";
import {
  parseUnits,
  formatUnits,
  formatUsd,
  formatStock,
  usd,
  stockUnits,
  creditLimitFor,
  previewSplit,
  strikeObligation,
  stockValue,
} from "../src/money";
import { scenarioMath, SCENARIO } from "../src/scenario";
import { explainRevert } from "../src/errors";

describe("integer money", () => {
  it("parses and formats without floating point", () => {
    expect(parseUnits("0.05", 6)).toBe(50_000n);
    expect(parseUnits("1600", 6)).toBe(1_600_000_000n);
    expect(formatUnits(1_600_000_001n, 6)).toBe("1600.000001");
    expect(() => parseUnits("1e5", 6)).toThrow();
    expect(() => parseUnits("0.0000001", 6)).toThrow();
  });

  it("formats USD for display", () => {
    expect(formatUsd(usd(1600))).toBe("$1,600.00");
    expect(formatUsd(50_000n)).toBe("$0.05");
    expect(formatUsd(5_000n)).toBe("$0.005");
    expect(formatUsd(25_000n)).toBe("$0.025");
    expect(formatUsd(799_975_000n)).toBe("$799.98");
    expect(formatUsd(19_999n)).toBe("$0.02");
    expect(formatUsd(7_500n)).toBe("$0.0075");
    expect(formatUsd(0n)).toBe("$0.00");
    expect(formatUsd(-usd(3))).toBe("-$3.00");
  });

  it("formats stock", () => {
    expect(formatStock(stockUnits(10))).toBe("10");
    expect(formatStock(stockUnits("10.5"))).toBe("10.5");
  });

  it("scenario math matches the contracts", () => {
    expect(strikeObligation(SCENARIO.quantity, SCENARIO.strike)).toBe(usd(16));
    const m = scenarioMath(SCENARIO.saturdayPrice);
    expect(m.protectedValue).toBe(usd(16));
    expect(m.boundedLimit).toBe(usd("11.2"));
    expect(m.marketValue).toBe(usd("14.5"));
    expect(m.conventionalLimit).toBe(usd("7.25"));
    expect(m.conventionalLimit < SCENARIO.borrow).toBe(true);
    expect(scenarioMath(SCENARIO.fridayPrice).conventionalLimit).toBe(usd(9));
    expect(stockValue(SCENARIO.quantity, SCENARIO.fridayPrice)).toBe(usd(18));
    expect(SCENARIO.overLimitRequest > m.boundedLimit).toBe(true);
    expect(creditLimitFor(usd(1600), 7000n, 1000n)).toBe(usd(1008));
  });

  it("revenue split conserves every base unit", () => {
    for (const [amt, debt] of [
      [50_000n, 0n],
      [50_000n, usd(800)],
      [7n, usd(800)],
      [50_000n, 10_000n],
    ] as const) {
      const s = previewSplit(amt, debt);
      expect(s.toReserve + s.toRepayment + s.toTreasury).toBe(amt);
      expect(s.toRepayment <= debt).toBe(true);
    }
    expect(previewSplit(50_000n, 0n)).toEqual({ toReserve: 10_000n, toRepayment: 0n, toTreasury: 40_000n });
    expect(previewSplit(50_000n, usd(800))).toEqual({ toReserve: 10_000n, toRepayment: 25_000n, toTreasury: 15_000n });
  });

  it("explains reverts in plain English", () => {
    expect(explainRevert("ExceedsCreditLimit", [usd(1300), usd(1120), usd(1120)])).toBe(
      "Requested $1,300.00, but only $1,120.00 of protected credit is available (limit $1,120.00).",
    );
    expect(explainRevert("SomethingNew")).toContain("SomethingNew");
  });
});
