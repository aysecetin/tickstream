import { describe, expect, it } from "vitest";
import { changePct, parseFeedMessage } from "./parse";

/** Sample Coinbase ticker message (same shape as the real one). */
function tickerJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "ticker",
    sequence: 1,
    product_id: "BTC-USD",
    price: "100000.50",
    open_24h: "95000.00",
    volume_24h: "12345.678",
    low_24h: "94000",
    high_24h: "101000",
    best_bid: "100000.49",
    best_ask: "100000.51",
    side: "buy",
    time: "2026-12-03T10:00:00.000000Z",
    trade_id: 42,
    last_size: "0.01",
    ...overrides,
  });
}

describe("parseFeedMessage: ticker", () => {
  it("turns a valid ticker into a numeric Tick", () => {
    const msg = parseFeedMessage(tickerJson(), 123.4);

    expect(msg.kind).toBe("tick");
    if (msg.kind !== "tick") return; // type narrowing

    expect(msg.tick).toEqual({
      productId: "BTC-USD",
      price: 100000.5,
      open24h: 95000,
      changePct24h: expect.closeTo(5.2637, 3),
      volume24h: 12345.678,
      exchangeTime: Date.parse("2026-12-03T10:00:00.000Z"),
      receivedAt: 123.4,
    });
  });

  it("rejects an empty-string price (Number('') === 0 trap)", () => {
    const msg = parseFeedMessage(tickerJson({ price: "" }), 0);
    expect(msg.kind).toBe("invalid");
  });

  it.each([
    ["non-numeric price", { price: "abc" }],
    ["missing volume", { volume_24h: undefined }],
    ["Infinity", { open_24h: "Infinity" }],
    ["missing product_id", { product_id: undefined }],
  ])("rejects bad fields: %s", (_label, overrides) => {
    expect(parseFeedMessage(tickerJson(overrides), 0).kind).toBe("invalid");
  });

  it("falls back to now when time is unparseable instead of dropping the tick", () => {
    const before = Date.now();
    const msg = parseFeedMessage(tickerJson({ time: "not-a-date" }), 0);
    expect(msg.kind).toBe("tick");
    if (msg.kind !== "tick") return;
    expect(msg.tick.exchangeTime).toBeGreaterThanOrEqual(before);
  });
});

describe("parseFeedMessage: other messages", () => {
  it("reads product_ids from a subscriptions confirmation", () => {
    const raw = JSON.stringify({
      type: "subscriptions",
      channels: [{ name: "ticker", product_ids: ["BTC-USD", "ETH-USD"] }],
    });
    expect(parseFeedMessage(raw, 0)).toEqual({
      kind: "subscriptions",
      productIds: ["BTC-USD", "ETH-USD"],
    });
  });

  it("joins message and reason for an error", () => {
    const raw = JSON.stringify({
      type: "error",
      message: "Failed to subscribe",
      reason: "FOO-USD is not a valid product",
    });
    expect(parseFeedMessage(raw, 0)).toEqual({
      kind: "error",
      message: "Failed to subscribe: FOO-USD is not a valid product",
    });
  });

  it("ignores unknown types (heartbeat, etc.)", () => {
    const raw = JSON.stringify({ type: "heartbeat" });
    expect(parseFeedMessage(raw, 0)).toEqual({ kind: "ignored", type: "heartbeat" });
  });

  it.each([
    ["malformed JSON", "{not json"],
    ["array", "[1,2,3]"],
    ["no type", '{"price":"1"}'],
    ["binary frame", new ArrayBuffer(4)],
  ])("returns invalid without throwing: %s", (_label, raw) => {
    expect(parseFeedMessage(raw, 0).kind).toBe("invalid");
  });
});

describe("changePct", () => {
  it("computes the percent change", () => {
    expect(changePct(110, 100)).toBeCloseTo(10);
    expect(changePct(90, 100)).toBeCloseTo(-10);
  });

  it("returns 0 when open is 0 instead of dividing by zero", () => {
    expect(changePct(5, 0)).toBe(0);
  });
});
