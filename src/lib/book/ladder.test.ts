import { describe, expect, it } from "vitest";
import { buildLadder, decimalsOf, formatBps, formatSize, ladderSignature } from "./ladder";
import { OrderBook } from "./order-book";

function view(bids: [string, string][], asks: [string, string][], levels = 10) {
  const book = new OrderBook("BTC-USD");
  book.applySnapshot({ productId: "BTC-USD", bids, asks });
  return book.view(levels);
}

describe("buildLadder", () => {
  it("asks are shown farthest-first so the best ask sits next to the spread", () => {
    const ladder = buildLadder(view([["100", "1"]], [["101", "1"], ["102", "1"], ["103", "1"]]));
    expect(ladder.asks.map((r) => r.priceText)).toEqual(["103", "102", "101"]);
  });

  it("totals accumulate from the best level outwards", () => {
    const ladder = buildLadder(view([["100", "1"], ["99", "2"]], [["101", "0.5"], ["102", "0.25"]]));
    expect(ladder.bids.map((r) => r.totalText)).toEqual(["1.0000", "3.0000"]);
    // asks reversed for display: farthest (102, total 0.75) first
    expect(ladder.asks.map((r) => r.totalText)).toEqual(["0.7500", "0.5000"]);
  });

  it("depth bars share one scale across both sides", () => {
    const ladder = buildLadder(view([["100", "1"], ["99", "3"]], [["101", "2"]]));
    expect(ladder.bids.map((r) => r.depth)).toEqual([0.25, 1]); // bids total 4 = max
    expect(ladder.asks.map((r) => r.depth)).toEqual([0.5]); // 2 / 4
  });

  it("formats the spread with the exchange's decimals (no float noise) and in bps", () => {
    const ladder = buildLadder(view([["52933.13", "1"]], [["52933.14", "1"]]));
    expect(ladder.spreadText).toBe("0.01"); // not 0.010000000002037268
    expect(ladder.spreadBpsText).toBe("<0.01"); // not "0.00": the spread is tiny, not zero
    const wide = buildLadder(view([["99.50", "1"]], [["100.50", "1"]]));
    expect(wide.spreadText).toBe("1.00");
    expect(wide.spreadBpsText).toBe("100.00"); // 1 / 100 = 1% = 100 bp
  });

  it("no spread when a side is empty or the book isn't ready", () => {
    expect(buildLadder(view([["100", "1"]], [])).spreadText).toBeNull();
    const syncing = new OrderBook("BTC-USD").view(10);
    expect(buildLadder(syncing)).toMatchObject({ asks: [], bids: [], spreadText: null });
  });
});

describe("formatting helpers", () => {
  it("decimalsOf", () => {
    expect(decimalsOf("52617.80")).toBe(2);
    expect(decimalsOf("0.00000344")).toBe(8);
    expect(decimalsOf("100")).toBe(0);
  });

  it("formatSize: 4 decimals for small sizes, compact for huge ones", () => {
    expect(formatSize(0.01463659)).toBe("0.0146");
    expect(formatSize(1234.5)).toBe("1,234.5000");
    expect(formatSize(18_234_567)).toBe("18.2M");
  });

  it("tiny sizes don't collapse to 0.0000", () => {
    expect(formatSize(0.00001234)).toBe("0.00001234");
    expect(formatSize(0.00000001)).toBe("0.00000001");
    expect(formatSize(0.00002)).toBe("0.00002");
    expect(formatSize(0.0001)).toBe("0.0001");
  });

  it("bps: <0.01 for a tiny positive spread, two decimals otherwise", () => {
    expect(formatBps(0.0019)).toBe("<0.01");
    expect(formatBps(0.006)).toBe("0.01");
    expect(formatBps(1.02)).toBe("1.02");
    expect(formatBps(0)).toBe("0.00");
  });
});

describe("ladderSignature", () => {
  it("changes when a visible level changes, not when a hidden one does", () => {
    const book = new OrderBook("BTC-USD");
    book.applySnapshot({
      productId: "BTC-USD",
      bids: [["100", "1"], ["50", "1"]],
      asks: [["101", "1"]],
    });
    const before = ladderSignature(book.view(1));

    book.applyUpdate({ productId: "BTC-USD", changes: [["buy", "50", "7"]] }); // level 2: hidden at depth 1
    expect(ladderSignature(book.view(1))).toBe(before);

    book.applyUpdate({ productId: "BTC-USD", changes: [["buy", "100", "2"]] }); // visible
    expect(ladderSignature(book.view(1))).not.toBe(before);
  });

  it("includes product and status", () => {
    const a = new OrderBook("BTC-USD").view(10);
    const b = new OrderBook("ETH-USD").view(10);
    expect(ladderSignature(a)).not.toBe(ladderSignature(b));
  });
});
