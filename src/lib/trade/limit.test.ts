import { beforeEach, describe, expect, it } from "vitest";
import { liveChanges } from "@/hooks/useLimitOrderWatcher";
import type { TickRow } from "@/store/ticker-store";
import { useTradeStore } from "@/store/trade-store";
import {
  availableBalance,
  findFillable,
  limitBaseAmount,
  type LimitOrder,
  MAX_OPEN_ORDERS,
  reservedBalances,
  validateLimit,
  type LimitContext,
} from "./limit";

const order = (over: Partial<LimitOrder>): LimitOrder => ({
  id: 1,
  productId: "BTC-USD",
  side: "buy",
  base: 0.02,
  price: 49_000,
  createdAt: 1,
  ...over,
});

describe("reserved and available funds", () => {
  const open = [order({}), order({ id: 2, side: "sell", base: 0.5, productId: "ETH-USD", price: 3000 })];

  it("a buy reserves USD, a sell reserves coins", () => {
    expect(reservedBalances(open)).toEqual({ USD: 980, ETH: 0.5 });
    expect(availableBalance({ USD: 1000, ETH: 0.5 }, open, "USD")).toBe(20);
    expect(availableBalance({ USD: 1000, ETH: 0.5 }, open, "ETH")).toBe(0);
    expect(availableBalance({ USD: 1000 }, open, "BTC")).toBe(0);
  });

  it("a USD amount becomes coins rounded down, so it's never exceeded", () => {
    const base = limitBaseAmount("quote", 1000, 49_000);
    expect(base).toBe(0.02040816);
    expect(base * 49_000).toBeLessThanOrEqual(1000);
    expect(limitBaseAmount("base", 0.5, 49_000)).toBe(0.5);
  });
});

describe("validateLimit", () => {
  const ok: LimitContext = {
    side: "buy",
    price: 49_000,
    base: 0.02,
    currentPrice: 50_000,
    availableUsd: 1000,
    availableBase: 1,
    baseSymbol: "BTC",
    openCount: 0,
  };

  it("accepts a resting order", () => {
    expect(validateLimit(ok)).toBeNull();
    expect(validateLimit({ ...ok, side: "sell", price: 51_000 })).toBeNull();
  });

  it("refuses a limit that would fill immediately", () => {
    expect(validateLimit({ ...ok, price: 50_000 })).toMatch(/below the current price/);
    expect(validateLimit({ ...ok, side: "sell", price: 49_000 })).toMatch(/above the current price/);
  });

  it("refuses bad input, too little, too much and too many", () => {
    expect(validateLimit({ ...ok, currentPrice: null })).toMatch(/live price/);
    expect(validateLimit({ ...ok, price: null })).toMatch(/limit price/);
    expect(validateLimit({ ...ok, base: null })).toMatch(/Enter an amount/);
    expect(validateLimit({ ...ok, base: 0 })).toMatch(/greater than zero/);
    expect(validateLimit({ ...ok, base: 0.00001 })).toMatch(/Minimum/);
    expect(validateLimit({ ...ok, base: 0.03 })).toBe("Not enough available USD.");
    expect(validateLimit({ ...ok, side: "sell", price: 51_000, base: 2 })).toBe("Not enough available BTC.");
    expect(validateLimit({ ...ok, openCount: MAX_OPEN_ORDERS })).toMatch(/up to 20/);
  });
});

describe("findFillable", () => {
  it("a buy fills at or below its limit, a sell at or above; oldest first", () => {
    const open = [
      order({ id: 2, createdAt: 2 }),
      order({ id: 1, createdAt: 1 }),
      order({ id: 3, side: "sell", price: 49_000, createdAt: 3 }),
      order({ id: 4, productId: "ETH-USD" }),
    ];
    expect(findFillable(open, { "BTC-USD": 49_000 })).toEqual([1, 2, 3]);
    expect(findFillable(open, { "BTC-USD": 48_000 })).toEqual([1, 2]);
    expect(findFillable(open, { "BTC-USD": 50_000 })).toEqual([3]);
    expect(findFillable(open, {})).toEqual([]);
  });
});

describe("only live prices fill", () => {
  const row = (price: number) => ({ price }) as TickRow;
  const live = {
    rows: { "BTC-USD": row(1), "ETH-USD": row(2) },
    source: "coinbase",
    status: "open",
    offlineSince: null,
    lastLiveAt: 1,
  } as const;
  const prev = { rows: { "ETH-USD": live.rows["ETH-USD"] } };

  it("reports only the pairs that changed", () => {
    expect(liveChanges(live, prev)).toEqual({ "BTC-USD": 1 });
  });

  it("reports nothing from the simulator or a lost connection", () => {
    expect(liveChanges({ ...live, source: "simulator" }, prev)).toEqual({});
    expect(liveChanges({ ...live, status: "reconnecting", offlineSince: 5 }, prev)).toEqual({});
  });
});

describe("limit orders in the account", () => {
  const store = () => useTradeStore.getState();
  beforeEach(() => store().reset());

  it("placing reserves without moving balances; cancelling frees it", () => {
    store().placeLimit({ productId: "BTC-USD", side: "buy", base: 0.02, price: 49_000 });
    store().placeLimit({ productId: "BTC-USD", side: "buy", base: 0.02, price: 48_000 });
    const [second, first] = store().openOrders;
    expect(second!.id).not.toBe(first!.id);
    expect(store().balances).toEqual({ USD: 10_000 });
    expect(availableBalance(store().balances, store().openOrders, "USD")).toBe(8060);
    store().cancelLimit(first!.id);
    expect(availableBalance(store().balances, store().openOrders, "USD")).toBe(9040);
  });

  it("filling moves balances at the limit price, records a limit order and a notice, once", () => {
    store().placeLimit({ productId: "BTC-USD", side: "buy", base: 0.02, price: 49_000 });
    const id = store().openOrders[0]!.id;
    store().fillLimits([id]);
    store().fillLimits([id]); // the same id again does nothing
    expect(store().openOrders).toEqual([]);
    expect(store().balances).toEqual({ USD: 9020, BTC: 0.02 });
    expect(store().orders).toHaveLength(1);
    expect(store().orders[0]).toMatchObject({ type: "limit", avgPrice: 49_000, quote: 980 });
    expect(store().costBasis.BTC).toBe(980);
    expect(store().fillNotices).toHaveLength(1);
  });

  it("drops an order the account can no longer cover (hand-edited save)", () => {
    useTradeStore.setState({ openOrders: [order({ side: "sell", base: 1 })] });
    store().fillLimits([1]);
    expect(store().openOrders).toEqual([]);
    expect(store().orders).toEqual([]);
    expect(store().balances).toEqual({ USD: 10_000 });
  });

  it("reset clears open orders", () => {
    store().placeLimit({ productId: "BTC-USD", side: "buy", base: 0.02, price: 49_000 });
    store().reset();
    expect(store().openOrders).toEqual([]);
  });
});
