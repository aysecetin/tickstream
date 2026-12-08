import { describe, expect, it } from "vitest";
import { parseDecimal, SortedLevels } from "./sorted-levels";

const prices = (side: SortedLevels) => side.top(1_000).map((l) => l.priceText);

describe("SortedLevels: set", () => {
  it("asks stay ascending, bids descending", () => {
    const asks = new SortedLevels("asc");
    const bids = new SortedLevels("desc");
    for (const p of ["101", "99", "100", "102"]) {
      asks.set(p, "1");
      bids.set(p, "1");
    }
    expect(prices(asks)).toEqual(["99", "100", "101", "102"]);
    expect(prices(bids)).toEqual(["102", "101", "100", "99"]);
  });

  it("size is the NEW total, not a delta", () => {
    const asks = new SortedLevels("asc");
    asks.set("100", "2");
    expect(asks.set("100", "5")).toBe("updated");
    expect(asks.best()?.size).toBe(5); // not 7
  });

  it("size 0 removes the level; removing a missing level is ignored", () => {
    const asks = new SortedLevels("asc");
    asks.set("100", "1");
    asks.set("101", "1");
    expect(asks.set("100", "0.00000000")).toBe("removed");
    expect(prices(asks)).toEqual(["101"]);
    expect(asks.set("555", "0")).toBe("ignored");
    expect(asks.length).toBe(1);
  });

  it("removing the best level promotes the next one", () => {
    const bids = new SortedLevels("desc");
    bids.set("100", "1");
    bids.set("99", "1");
    bids.set("100", "0");
    expect(bids.best()?.priceText).toBe("99");
  });

  it('"1.10" and "1.1" are the same level (lookup by numeric value)', () => {
    const asks = new SortedLevels("asc");
    asks.set("1.10", "3");
    expect(asks.set("1.1", "4")).toBe("updated");
    expect(asks.length).toBe(1);
  });

  it("keeps the exchange's price text for display", () => {
    const asks = new SortedLevels("asc");
    asks.set("52617.80", "0.5");
    expect(asks.best()?.priceText).toBe("52617.80");
  });

  it.each([["abc"], [""], ["-1"], ["Infinity"]])("ignores a malformed price/size: %s", (bad) => {
    const asks = new SortedLevels("asc");
    expect(asks.set(bad, "1")).toBe("ignored");
    expect(asks.set("100", bad)).toBe("ignored");
    expect(asks.length).toBe(0);
  });
});

describe("SortedLevels: load (snapshot)", () => {
  it("loads already-sorted input as-is", () => {
    const bids = new SortedLevels("desc");
    bids.load([["102", "1"], ["101", "2"], ["100", "3"]]);
    expect(prices(bids)).toEqual(["102", "101", "100"]);
  });

  it("sorts unsorted input once", () => {
    const asks = new SortedLevels("asc");
    asks.load([["101", "1"], ["99", "1"], ["100", "1"]]);
    expect(prices(asks)).toEqual(["99", "100", "101"]);
  });

  it("drops zero sizes and malformed entries, dedupes equal prices (last wins)", () => {
    const asks = new SortedLevels("asc");
    asks.load([["100", "1"], ["101", "0"], ["x", "1"], ["102", "1"], ["100", "9"]]);
    expect(prices(asks)).toEqual(["100", "102"]);
    expect(asks.best()?.size).toBe(9);
  });

  it("replaces the previous contents", () => {
    const asks = new SortedLevels("asc");
    asks.set("1", "1");
    asks.load([["5", "1"]]);
    expect(prices(asks)).toEqual(["5"]);
  });
});

describe("SortedLevels: top", () => {
  it("returns at most n levels, as copies", () => {
    const asks = new SortedLevels("asc");
    asks.load([["1", "1"], ["2", "1"], ["3", "1"]]);
    expect(asks.top(2).map((l) => l.priceText)).toEqual(["1", "2"]);
    expect(asks.top(10)).toHaveLength(3);
    const copy = asks.top(1)[0];
    if (copy) copy.size = 999;
    expect(asks.best()?.size).toBe(1); // the book wasn't mutated
  });
});

describe("SortedLevels: topArrays", () => {
  it("returns the best n prices and sizes in order, as typed arrays", () => {
    const asks = new SortedLevels("asc");
    asks.load([["101", "2"], ["102", "0.5"], ["103", "1"]]);
    const { prices, sizes } = asks.topArrays(2);
    expect(prices).toBeInstanceOf(Float64Array);
    expect([...prices]).toEqual([101, 102]);
    expect([...sizes]).toEqual([2, 0.5]);
  });

  it("is shorter when the side holds fewer levels, empty when empty", () => {
    const bids = new SortedLevels("desc");
    bids.load([["99", "1"], ["100", "3"]]);
    expect([...bids.topArrays(5).prices]).toEqual([100, 99]);
    expect(new SortedLevels("asc").topArrays(5).prices.length).toBe(0);
  });
});

describe("SortedLevels: randomized comparison against a reference model", () => {
  /**
   * The reference model is obviously correct (a Map, sorted from scratch every time) but slow.
   * After every one of 2,000 random operations, both must agree exactly. This catches
   * off-by-one mistakes in the binary search that hand-picked examples can miss.
   */
  it.each(["asc", "desc"] as const)("matches a sort-every-time Map (%s)", (order) => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31; // deterministic LCG
      return seed / 2 ** 31;
    };

    const side = new SortedLevels(order);
    const model = new Map<number, number>();

    for (let i = 0; i < 2_000; i++) {
      // ~40 distinct prices so inserts, updates and deletes all happen often.
      const price = Math.floor(random() * 40) + 100;
      const size = random() < 0.4 ? 0 : Math.round(random() * 1000) / 100;
      side.set(String(price), String(size));
      if (size === 0) model.delete(price);
      else model.set(price, size);

      const expected = [...model.entries()]
        .sort((a, b) => (order === "asc" ? a[0] - b[0] : b[0] - a[0]))
        .map(([p, s]) => [p, s]);
      const actual = side.top(1_000).map((l) => [l.price, l.size]);
      expect(actual).toEqual(expected);
    }
  });
});

describe("parseDecimal", () => {
  it("accepts non-negative decimals, rejects the rest", () => {
    expect(parseDecimal("0.00000018")).toBe(0.00000018);
    expect(parseDecimal("0")).toBe(0);
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal(" ")).toBeNull();
    expect(parseDecimal("-5")).toBeNull();
    expect(parseDecimal(5)).toBeNull();
  });
});
