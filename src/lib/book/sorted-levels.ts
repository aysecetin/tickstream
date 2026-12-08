/** One price level of the book. */
export interface Level {
  /** Numeric price, used for ordering and lookup. */
  price: number;
  /** Price exactly as the exchange sent it ("52617.80"), used for display. */
  priceText: string;
  size: number;
  sizeText: string;
}

export type SetResult = "inserted" | "updated" | "removed" | "ignored";

/** Parses a non-negative decimal string. Rejects "", " ", "abc", "Infinity", negatives. */
export function parseDecimal(text: unknown): number | null {
  if (typeof text !== "string" || text.trim() === "") return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * One side of an order book: price levels kept sorted at all times.
 *
 * Why a sorted array? The real BTC-USD book has ~34,000 levels and ~1,000 changes/s,
 * half of them deletions. We only display the top 10, but must keep every level: when the
 * best price is removed, the next one comes from deeper in the book.
 *  - Lookup: binary search, O(log n) ≈ 15 steps for 34k levels.
 *  - Insert/remove: O(n) splice, but shifting a contiguous array of ~27k references
 *    takes microseconds.
 *  - Top N: `slice(0, n)`, no sorting per frame.
 * A balanced tree would be asymptotically better, but more complex and easier to get wrong;
 * a heap can't remove arbitrary levels efficiently.
 */
export class SortedLevels {
  /** "desc" for bids (best = highest), "asc" for asks (best = lowest). */
  readonly order: "asc" | "desc";
  private levels: Level[] = [];

  constructor(order: "asc" | "desc") {
    this.order = order;
  }

  get length(): number {
    return this.levels.length;
  }

  /** Does price `a` come before price `b` on this side? */
  private before(a: number, b: number): boolean {
    return this.order === "asc" ? a < b : a > b;
  }

  /**
   * Binary search: index where `price` is, or where it would be inserted.
   * Lookup is by numeric value, so "1.10" and "1.1" are the same level.
   */
  private search(price: number): { index: number; found: boolean } {
    let lo = 0;
    let hi = this.levels.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const midPrice = (this.levels[mid] as Level).price;
      if (this.before(midPrice, price)) lo = mid + 1;
      else hi = mid;
    }
    const found = lo < this.levels.length && (this.levels[lo] as Level).price === price;
    return { index: lo, found };
  }

  /**
   * Applies one level change. `sizeText` is the NEW total size at that price, not a delta;
   * a size of 0 removes the level.
   */
  set(priceText: string, sizeText: string): SetResult {
    const price = parseDecimal(priceText);
    const size = parseDecimal(sizeText);
    if (price === null || size === null) return "ignored";

    const { index, found } = this.search(price);
    if (size === 0) {
      if (!found) return "ignored"; // removing a level we don't have: nothing to do
      this.levels.splice(index, 1);
      return "removed";
    }
    if (found) {
      const level = this.levels[index] as Level;
      level.size = size;
      level.sizeText = sizeText;
      return "updated";
    }
    this.levels.splice(index, 0, { price, priceText, size, sizeText });
    return "inserted";
  }

  /**
   * Replaces the whole side (snapshot). Coinbase sends snapshots already sorted, so this is
   * one linear pass; inserting 34k levels one by one would splice 34k times. If the input
   * isn't sorted after all, it's sorted once. Zero sizes and malformed entries are dropped.
   */
  load(entries: ReadonlyArray<readonly [string, string]>): void {
    const levels: Level[] = [];
    let sorted = true;
    for (const [priceText, sizeText] of entries) {
      const price = parseDecimal(priceText);
      const size = parseDecimal(sizeText);
      if (price === null || size === null || size === 0) continue;
      const prev = levels.at(-1);
      if (prev && !this.before(prev.price, price)) sorted = false;
      levels.push({ price, priceText, size, sizeText });
    }
    if (!sorted) {
      levels.sort((a, b) => (this.order === "asc" ? a.price - b.price : b.price - a.price));
      // Duplicate prices would break binary search; keep the last occurrence of each.
      this.levels = levels.filter((l, i) => levels[i + 1]?.price !== l.price);
    } else {
      this.levels = levels;
    }
  }

  /** Best level (highest bid / lowest ask), or undefined if the side is empty. */
  best(): Level | undefined {
    return this.levels[0];
  }

  /** The best `n` levels. Returns a copy; callers can't mutate the book. */
  top(n: number): Level[] {
    return this.levels.slice(0, n).map((l) => ({ ...l }));
  }

  /**
   * Prices and sizes of the best `n` levels as two typed arrays. No objects are allocated per
   * level, and the arrays can be transferred from a Worker without copying.
   */
  topArrays(n: number): { prices: Float64Array; sizes: Float64Array } {
    const count = Math.min(n, this.levels.length);
    const prices = new Float64Array(count);
    const sizes = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const level = this.levels[i] as Level;
      prices[i] = level.price;
      sizes[i] = level.size;
    }
    return { prices, sizes };
  }

  clear(): void {
    this.levels = [];
  }
}
