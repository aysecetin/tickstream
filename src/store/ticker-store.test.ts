import { describe, expect, it } from "vitest";
import type { Tick } from "@/lib/feed/types";
import { applyTick } from "./ticker-store";

function tick(price: number, volume24h = 1000): Tick {
  return {
    productId: "BTC-USD",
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
