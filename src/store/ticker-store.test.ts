import { describe, expect, it } from "vitest";
import type { Tick } from "@/lib/feed/types";
import { applyTick, useTickerStore } from "./ticker-store";

function tick(price: number, volume24h = 1000, productId = "BTC-USD"): Tick {
  return {
    productId,
    price,
    open24h: 100,
    changePct24h: 0,
    volume24h,
    exchangeTime: 0,
    receivedAt: 0,
  };
}

describe("applyTick", () => {
  it("first tick: no direction, no flash", () => {
    const row = applyTick(undefined, tick(100));
    expect(row.direction).toBe("none");
    expect(row.flashSeq).toBe(0);
  });

  it("price up: up + flashSeq increments", () => {
    const row = applyTick(applyTick(undefined, tick(100)), tick(101));
    expect(row.direction).toBe("up");
    expect(row.flashSeq).toBe(1);
  });

  it("price down: down + flashSeq increments", () => {
    const row = applyTick(applyTick(undefined, tick(100)), tick(99));
    expect(row.direction).toBe("down");
    expect(row.flashSeq).toBe(1);
  });

  it("same price: flash not retriggered, but volume is updated", () => {
    const up = applyTick(applyTick(undefined, tick(100)), tick(101));
    const same = applyTick(up, tick(101, 5000));
    expect(same.direction).toBe("up");
    expect(same.flashSeq).toBe(up.flashSeq);
    expect(same.volume24h).toBe(5000);
  });

  it("does not mutate the previous row (immutability)", () => {
    const prev = applyTick(undefined, tick(100));
    const snapshot = { ...prev };
    applyTick(prev, tick(105));
    expect(prev).toEqual(snapshot);
  });
});

describe("applyTicks (batched store update)", () => {
  it("applies a whole batch with a single store update", () => {
    useTickerStore.setState({ rows: {} });
    let notifications = 0;
    const unsubscribe = useTickerStore.subscribe(() => notifications++);

    useTickerStore
      .getState()
      .applyTicks([tick(100, 1, "BTC-USD"), tick(10, 1, "ETH-USD"), tick(1, 1, "SOL-USD")]);

    unsubscribe();
    expect(notifications).toBe(1);
    expect(Object.keys(useTickerStore.getState().rows)).toHaveLength(3);
  });

  it("rows not in the batch keep their object identity (so they don't re-render)", () => {
    useTickerStore.setState({ rows: {} });
    const { applyTicks } = useTickerStore.getState();
    applyTicks([tick(100, 1, "BTC-USD"), tick(10, 1, "ETH-USD")]);
    const before = useTickerStore.getState().rows;

    applyTicks([tick(101, 1, "BTC-USD")]);
    const after = useTickerStore.getState().rows;

    expect(after["ETH-USD"]).toBe(before["ETH-USD"]); // same reference
    expect(after["BTC-USD"]).not.toBe(before["BTC-USD"]);
  });

  it("an empty batch doesn't touch the store", () => {
    let notifications = 0;
    const unsubscribe = useTickerStore.subscribe(() => notifications++);
    useTickerStore.getState().applyTicks([]);
    unsubscribe();
    expect(notifications).toBe(0);
  });
});

describe("offlineSince (outage start time)", () => {
  it("is set when connecting starts, kept across retries, cleared once open", () => {
    const { setStatus } = useTickerStore.getState();
    setStatus("open");
    expect(useTickerStore.getState().offlineSince).toBeNull();

    setStatus("connecting");
    const since = useTickerStore.getState().offlineSince;
    expect(since).toEqual(expect.any(Number));

    setStatus("reconnecting", { attempt: 1, retryInMs: 500, retryAt: 0 });
    setStatus("connecting");
    expect(useTickerStore.getState().offlineSince).toBe(since); // same outage

    setStatus("open");
    expect(useTickerStore.getState().offlineSince).toBeNull();
  });

  it("is cleared when the source is stopped or changed", () => {
    const { setStatus, setSource } = useTickerStore.getState();
    setStatus("connecting");
    setStatus("closed");
    expect(useTickerStore.getState().offlineSince).toBeNull();

    setStatus("connecting");
    setSource(useTickerStore.getState().source === "coinbase" ? "simulator" : "coinbase");
    expect(useTickerStore.getState().offlineSince).toBeNull();
  });
});

describe("selectProduct", () => {
  it("defaults to the first pair and switches to a valid one", () => {
    expect(useTickerStore.getState().selectedProductId).toBe("BTC-USD");
    useTickerStore.getState().selectProduct("ETH-USD");
    expect(useTickerStore.getState().selectedProductId).toBe("ETH-USD");
  });

  it("ignores unknown ids", () => {
    useTickerStore.getState().selectProduct("ETH-USD");
    useTickerStore.getState().selectProduct("NOPE-USD");
    expect(useTickerStore.getState().selectedProductId).toBe("ETH-USD");
  });

  it("re-selecting the same pair notifies no one", () => {
    useTickerStore.getState().selectProduct("SOL-USD");
    let notifications = 0;
    const unsubscribe = useTickerStore.subscribe(() => notifications++);
    useTickerStore.getState().selectProduct("SOL-USD");
    unsubscribe();
    expect(notifications).toBe(0);
  });
});
