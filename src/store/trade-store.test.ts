import { beforeEach, describe, expect, it } from "vitest";
import { MAX_ORDERS, migrateAccount, STARTING_USD, useTradeStore } from "./trade-store";

beforeEach(() => useTradeStore.getState().reset());

describe("simulated account", () => {
  it("starts with play money only", () => {
    expect(useTradeStore.getState().balances).toEqual({ USD: STARTING_USD });
  });

  it("a buy moves USD into coins; a sell moves it back", () => {
    const { execute } = useTradeStore.getState();
    execute({ productId: "BTC-USD", side: "buy", base: 0.02, quote: 1000, avgPrice: 50_000 });
    expect(useTradeStore.getState().balances).toEqual({ USD: 9000, BTC: 0.02 });

    execute({ productId: "BTC-USD", side: "sell", base: 0.02, quote: 1100, avgPrice: 55_000 });
    expect(useTradeStore.getState().balances).toEqual({ USD: 10_100, BTC: 0 });
  });

  it("selling everything leaves exactly 0, not floating-point dust", () => {
    const { execute } = useTradeStore.getState();
    execute({ productId: "ETH-USD", side: "buy", base: 0.1 + 0.2, quote: 300, avgPrice: 1000 });
    execute({ productId: "ETH-USD", side: "sell", base: 0.3, quote: 300, avgPrice: 1000 });
    expect(useTradeStore.getState().balances.ETH).toBe(0);
  });

  it("keeps the newest orders first and reset clears everything", () => {
    const { execute, reset } = useTradeStore.getState();
    execute({ productId: "BTC-USD", side: "buy", base: 0.01, quote: 500, avgPrice: 50_000 });
    execute({ productId: "ETH-USD", side: "buy", base: 0.1, quote: 160, avgPrice: 1600 });
    expect(useTradeStore.getState().orders.map((o) => o.productId)).toEqual(["ETH-USD", "BTC-USD"]);
    reset();
    expect(useTradeStore.getState()).toMatchObject({ balances: { USD: STARTING_USD }, orders: [] });
  });

  it("tracks average cost and realized P&L, and drops a closed position", () => {
    const { execute } = useTradeStore.getState();
    execute({ productId: "BTC-USD", side: "buy", base: 1, quote: 100, avgPrice: 100 });
    execute({ productId: "BTC-USD", side: "buy", base: 1, quote: 200, avgPrice: 200 });
    execute({ productId: "BTC-USD", side: "sell", base: 1, quote: 180, avgPrice: 180 });
    expect(useTradeStore.getState()).toMatchObject({ costBasis: { BTC: 150 }, realizedPnl: 30 });

    execute({ productId: "BTC-USD", side: "sell", base: 1, quote: 100, avgPrice: 100 });
    expect(useTradeStore.getState()).toMatchObject({ costBasis: {}, realizedPnl: -20, realizedIncomplete: false });
  });

  it("records each order's realized P&L and gives same-millisecond orders different ids", () => {
    const { execute } = useTradeStore.getState();
    const first = execute({ productId: "BTC-USD", side: "buy", base: 1, quote: 100, avgPrice: 100 });
    const second = execute({ productId: "BTC-USD", side: "sell", base: 0.5, quote: 80, avgPrice: 160 });
    expect(first.realized).toBe(0);
    expect(second.realized).toBe(30);
    expect(second.id).toBeGreaterThan(first.id);
  });

  it("keeps at most MAX_ORDERS orders, newest first", () => {
    const { execute } = useTradeStore.getState();
    for (let i = 0; i < MAX_ORDERS + 5; i++) {
      execute({ productId: "BTC-USD", side: "buy", base: 0.0001, quote: 1, avgPrice: 10_000 });
    }
    const { orders } = useTradeStore.getState();
    expect(orders).toHaveLength(MAX_ORDERS);
    expect(orders[0]!.id).toBeGreaterThan(orders[1]!.id);
  });

  it("migrates a version 1 save with unknown cost instead of a guessed one", () => {
    const order = { id: 1, at: 1, productId: "BTC-USD", side: "sell" as const, base: 1, quote: 1, avgPrice: 1 };
    const migrated = migrateAccount({ balances: { USD: 9000, BTC: 0.02, ETH: 0 }, orders: [order] }, 1);
    expect(migrated).toMatchObject({
      balances: { USD: 9000, BTC: 0.02, ETH: 0 },
      costBasis: { BTC: null },
      realizedPnl: 0,
      realizedIncomplete: true,
    });
  });
});
