import { describe, expect, it } from "vitest";
import { applyFillToCost, totalEquity, valuePosition } from "./portfolio";

const buy = (base: number, quote: number) => ({ side: "buy" as const, base, quote });
const sell = (base: number, quote: number) => ({ side: "sell" as const, base, quote });

describe("applyFillToCost", () => {
  it("adds up the cost of buys", () => {
    expect(applyFillToCost(0, null, buy(1, 100))).toEqual({ cost: 100, realized: 0 });
    expect(applyFillToCost(1, 100, buy(1, 200))).toEqual({ cost: 300, realized: 0 });
  });

  it("a sell removes cost proportionally and realizes the difference", () => {
    expect(applyFillToCost(2, 300, sell(0.5, 120))).toEqual({ cost: 225, realized: 45 });
    expect(applyFillToCost(2, 300, sell(2, 250))).toEqual({ cost: 0, realized: -50 });
  });

  it("an unknown cost stays unknown until the position is closed", () => {
    expect(applyFillToCost(1, null, buy(1, 100))).toEqual({ cost: null, realized: 0 });
    expect(applyFillToCost(1, null, sell(0.5, 100))).toEqual({ cost: null, realized: null });
  });
});

describe("valuePosition", () => {
  it("values a position at a price", () => {
    expect(valuePosition(2, 200, 150)).toEqual({ avgCost: 100, value: 300, pnl: 100, pnlPct: 50 });
  });

  it("shows no value without a price and no P&L without a cost", () => {
    expect(valuePosition(2, 200, null)).toEqual({ avgCost: 100, value: null, pnl: null, pnlPct: null });
    expect(valuePosition(2, null, 150)).toEqual({ avgCost: null, value: 300, pnl: null, pnlPct: null });
  });
});

describe("totalEquity", () => {
  it("is cash plus holdings, ignoring emptied positions", () => {
    expect(totalEquity({ USD: 500, BTC: 2, ETH: 0 }, (c) => (c === "BTC" ? 100 : null))).toBe(700);
  });

  it("is null rather than partial when a held coin has no price", () => {
    expect(totalEquity({ USD: 500, BTC: 2 }, () => null)).toBeNull();
  });
});
