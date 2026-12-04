import { describe, expect, it } from "vitest";
import { findTriggered, isMet, MAX_ALERTS, type PriceAlert, validateAlert } from "./alerts";

const alert = (over: Partial<PriceAlert>): PriceAlert => ({
  id: "a",
  productId: "BTC-USD",
  direction: "above",
  target: 100,
  createdPrice: 90,
  createdAt: 0,
  triggered: null,
  ...over,
});

describe("validateAlert", () => {
  it("accepts a target on the right side of the current price", () => {
    expect(validateAlert("above", 110, 100, 0)).toBeNull();
    expect(validateAlert("below", 90, 100, 0)).toBeNull();
  });

  it("refuses an alert that would fire immediately", () => {
    expect(validateAlert("above", 100, 100, 0)).toMatch(/not above/);
    expect(validateAlert("below", 105, 100, 0)).toMatch(/not below/);
  });

  it("needs a live price, a number above zero, and room in the list", () => {
    expect(validateAlert("above", 110, null, 0)).toMatch(/Waiting/);
    expect(validateAlert("above", null, 100, 0)).toMatch(/Enter a price/);
    expect(validateAlert("below", 0, 100, 0)).toMatch(/greater than zero/);
    expect(validateAlert("above", 110, 100, MAX_ALERTS)).toMatch(/up to/);
  });
});

describe("isMet / findTriggered", () => {
  it("touching the target counts, in both directions", () => {
    expect(isMet({ direction: "above", target: 100 }, 100)).toBe(true);
    expect(isMet({ direction: "above", target: 100 }, 99.99)).toBe(false);
    expect(isMet({ direction: "below", target: 100 }, 100)).toBe(true);
    expect(isMet({ direction: "below", target: 100 }, 100.01)).toBe(false);
  });

  it("fires only active alerts for pairs that have a new price", () => {
    const alerts = [
      alert({ id: "btc-up", target: 100 }),
      alert({ id: "eth-down", productId: "ETH-USD", direction: "below", target: 50 }),
      alert({ id: "done", target: 100, triggered: { at: 1, price: 101 } }),
    ];
    expect(findTriggered(alerts, { "BTC-USD": 101 })).toEqual([{ id: "btc-up", price: 101 }]);
    expect(findTriggered(alerts, { "ETH-USD": 49, "SOL-USD": 1 })).toEqual([{ id: "eth-down", price: 49 }]);
    expect(findTriggered(alerts, { "BTC-USD": 99 })).toEqual([]);
  });

  it("a gap (reconnect) that jumps past the target still fires", () => {
    expect(findTriggered([alert({ target: 100 })], { "BTC-USD": 140 })).toHaveLength(1);
  });
});
