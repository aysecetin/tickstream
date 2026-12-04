import { describe, expect, it } from "vitest";
import { estimateMarketFill, MIN_ORDER_USD, parseAmount, validateOrder, type FillEstimate } from "./fill";

// Asks, best (lowest) first: 1 BTC at 100, 2 BTC at 101, 3 BTC at 103.
const ASKS = [
  { price: 100, size: 1 },
  { price: 101, size: 2 },
  { price: 103, size: 3 },
];
// Bids, best (highest) first.
const BIDS = [
  { price: 99, size: 1 },
  { price: 98, size: 2 },
];

describe("estimateMarketFill", () => {
  it("buy by USD inside the best level: best price, no impact", () => {
    const e = estimateMarketFill(ASKS, "buy", "quote", 50);
    expect(e).toMatchObject({ base: 0.5, quote: 50, avgPrice: 100, impactBps: 0, levelsUsed: 1, complete: true });
  });

  it("buy by USD across levels: takes a partial slice of the last level", () => {
    // 100 (1 BTC) + 202 (2 BTC) = 302, then 51.5 more at 103 = 0.5 BTC
    const e = estimateMarketFill(ASKS, "buy", "quote", 353.5);
    expect(e.base).toBeCloseTo(3.5, 10);
    expect(e.quote).toBeCloseTo(353.5, 10);
    expect(e.levelsUsed).toBe(3);
    expect(e.worstPrice).toBe(103);
    expect(e.avgPrice).toBeCloseTo(101, 10);
    expect(e.impactBps).toBeCloseTo(100, 6); // 1% worse than 100
    expect(e.complete).toBe(true);
  });

  it("buy by coins", () => {
    const e = estimateMarketFill(ASKS, "buy", "base", 2);
    expect(e.quote).toBeCloseTo(201, 10); // 1×100 + 1×101
    expect(e.levelsUsed).toBe(2);
  });

  it("sell walks the bids: average is below the best bid", () => {
    const e = estimateMarketFill(BIDS, "sell", "base", 2);
    expect(e.quote).toBeCloseTo(197, 10); // 99 + 98
    expect(e.avgPrice).toBeCloseTo(98.5, 10);
    expect(e.impactBps).toBeCloseTo((0.5 / 99) * 10_000, 6);
  });

  it("not enough depth → incomplete, fills what exists", () => {
    const e = estimateMarketFill(BIDS, "sell", "base", 10);
    expect(e.complete).toBe(false);
    expect(e.base).toBe(3);
  });

  it("empty book, zero or invalid amount → nothing fills", () => {
    expect(estimateMarketFill([], "buy", "quote", 100)).toMatchObject({ base: 0, avgPrice: null, complete: false });
    expect(estimateMarketFill(ASKS, "buy", "quote", 0)).toMatchObject({ base: 0, levelsUsed: 0, complete: false });
    expect(estimateMarketFill(ASKS, "buy", "quote", Number.NaN).levelsUsed).toBe(0);
  });
});

describe("validateOrder", () => {
  const est = (over: Partial<FillEstimate> = {}): FillEstimate => ({
    side: "buy",
    base: 0.01,
    quote: 500,
    avgPrice: 50_000,
    bestPrice: 50_000,
    worstPrice: 50_000,
    impactBps: 0,
    levelsUsed: 1,
    complete: true,
    ...over,
  });
  const ctx = { side: "buy" as const, amount: 500, estimate: est(), usdBalance: 10_000, baseBalance: 0, baseSymbol: "BTC" };

  it("a valid buy passes", () => {
    expect(validateOrder(ctx)).toBeNull();
  });

  it("explains each problem in plain words", () => {
    expect(validateOrder({ ...ctx, amount: null })).toMatch(/Enter a number/);
    expect(validateOrder({ ...ctx, amount: 0 })).toMatch(/greater than zero/);
    expect(validateOrder({ ...ctx, estimate: est({ complete: false }) })).toMatch(/liquidity/);
    expect(validateOrder({ ...ctx, estimate: est({ quote: MIN_ORDER_USD / 2 }) })).toMatch(/Minimum order/);
    expect(validateOrder({ ...ctx, usdBalance: 100 })).toMatch(/Not enough USD/);
  });

  it("a sell needs coins, not USD", () => {
    const sell = { ...ctx, side: "sell" as const, estimate: est({ side: "sell" }) };
    expect(validateOrder(sell)).toBe("Not enough BTC in your simulated balance.");
    expect(validateOrder({ ...sell, baseBalance: 0.01 })).toBeNull();
  });
});

describe("parseAmount", () => {
  it("accepts dot or comma decimals and spaces", () => {
    expect(parseAmount("250")).toBe(250);
    expect(parseAmount("0.015")).toBe(0.015);
    expect(parseAmount("1,5")).toBe(1.5);
    expect(parseAmount(" 1 000 ")).toBe(1000);
    expect(parseAmount(".5")).toBe(0.5);
  });

  it("rejects what it can't read unambiguously", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("1.000,5")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
    expect(parseAmount(".")).toBeNull();
  });
});
