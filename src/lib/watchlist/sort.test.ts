import { describe, expect, it } from "vitest";
import { readSaved } from "@/store/watchlist-store";
import { nextSort, orderPairs, type SortableRow } from "./sort";

const ids = ["BTC-USD", "ETH-USD", "SOL-USD", "ADA-USD"];
const row = (price: number, changePct24h: number, volume24h: number): SortableRow => ({
  price,
  changePct24h,
  volume24h,
});
const rows = {
  "BTC-USD": row(50_000, 1, 10), // $500k
  "ETH-USD": row(2_500, -2, 1_000), // $2.5M
  "SOL-USD": row(150, 5, 100), // $15k
  // ADA has no data yet
};

describe("orderPairs", () => {
  it("keeps the default order without favorites or a sort", () => {
    expect(orderPairs(ids, rows, [], null)).toEqual(ids);
  });

  it("pins favorites on top, in default order, and ignores unknown ids", () => {
    expect(orderPairs(ids, rows, ["SOL-USD", "ETH-USD", "XXX-USD"], null)).toEqual([
      "ETH-USD",
      "SOL-USD",
      "BTC-USD",
      "ADA-USD",
    ]);
  });

  it("sorts by price, change and USD volume; pairs without data stay last both ways", () => {
    expect(orderPairs(ids, rows, [], { key: "price", dir: "desc" })).toEqual(ids);
    expect(orderPairs(ids, rows, [], { key: "price", dir: "asc" })).toEqual([
      "SOL-USD",
      "ETH-USD",
      "BTC-USD",
      "ADA-USD",
    ]);
    expect(orderPairs(ids, rows, [], { key: "change", dir: "desc" })).toEqual([
      "SOL-USD",
      "BTC-USD",
      "ETH-USD",
      "ADA-USD",
    ]);
    expect(orderPairs(ids, rows, [], { key: "volume", dir: "desc" })).toEqual([
      "ETH-USD",
      "BTC-USD",
      "SOL-USD",
      "ADA-USD",
    ]);
  });

  it("sorts inside the favorites group and the rest separately", () => {
    expect(orderPairs(ids, rows, ["BTC-USD", "SOL-USD"], { key: "pair", dir: "asc" })).toEqual([
      "BTC-USD",
      "SOL-USD",
      "ADA-USD",
      "ETH-USD",
    ]);
  });

  it("does not change the input", () => {
    const input = [...ids];
    orderPairs(input, rows, ["ADA-USD"], { key: "pair", dir: "desc" });
    expect(input).toEqual(ids);
  });
});

describe("nextSort", () => {
  it("cycles numbers desc → asc → off", () => {
    expect(nextSort(null, "price")).toEqual({ key: "price", dir: "desc" });
    expect(nextSort({ key: "price", dir: "desc" }, "price")).toEqual({ key: "price", dir: "asc" });
    expect(nextSort({ key: "price", dir: "asc" }, "price")).toBeNull();
  });

  it("starts names at A→Z, and another column starts its own cycle", () => {
    expect(nextSort(null, "pair")).toEqual({ key: "pair", dir: "asc" });
    expect(nextSort({ key: "pair", dir: "asc" }, "pair")).toEqual({ key: "pair", dir: "desc" });
    expect(nextSort({ key: "pair", dir: "desc" }, "volume")).toEqual({ key: "volume", dir: "desc" });
  });
});

describe("saved watchlist", () => {
  it("keeps valid data and drops the rest", () => {
    expect(readSaved({ favorites: ["ETH-USD", 3], sort: { key: "change", dir: "asc" } })).toEqual({
      favorites: ["ETH-USD"],
      sort: { key: "change", dir: "asc" },
    });
    for (const bad of [null, "x", { favorites: "BTC", sort: { key: "name", dir: "asc" } }, { sort: { key: "price" } }]) {
      expect(readSaved(bad)).toEqual({ favorites: [], sort: null });
    }
  });
});
