import type { BookView } from "./order-book";
import type { Level } from "./sorted-levels";

/** One display row of the ladder. Strings are pre-formatted so rows can compare props cheaply. */
export interface LadderRow {
  priceText: string;
  sizeText: string;
  totalText: string;
  /** Cumulative size ÷ the largest cumulative size on screen (0..1), for the depth bar. */
  depth: number;
}

export interface Ladder {
  /** Display order: farthest ask first, best ask last (closest to the spread). */
  asks: LadderRow[];
  /** Display order: best bid first. */
  bids: LadderRow[];
  spreadText: string | null;
  /** Spread in basis points of mid (1 bp = 0.01%). */
  spreadBpsText: string | null;
}

/** Number of decimals in an exchange price string: "52617.80" → 2. */
export function decimalsOf(priceText: string): number {
  const dot = priceText.indexOf(".");
  return dot === -1 ? 0 : priceText.length - dot - 1;
}

const sizeFormat = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});
const compactFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/**
 * 0.01463659 → "0.0146"; 18234567 → "18.2M" (SHIB-sized books).
 * Below 0.0001 four decimals would print "0.0000", which reads as an empty level (BTC sizes go
 * down to 0.00000001): those get up to 8 decimals, trailing zeros trimmed ("0.00001234").
 */
export function formatSize(size: number): string {
  if (size >= 10_000) return compactFormat.format(size);
  if (size > 0 && size < 0.0001) return size.toFixed(8).replace(/0+$/, "");
  return sizeFormat.format(size);
}

/** Spread in bps, two decimals; a positive spread below 0.01 bp shows "<0.01", not "0.00". */
export function formatBps(bps: number): string {
  return bps > 0 && bps < 0.005 ? "<0.01" : bps.toFixed(2);
}

function toRows(levels: readonly Level[]): { rows: Omit<LadderRow, "depth">[]; totals: number[] } {
  let running = 0;
  const totals: number[] = [];
  const rows = levels.map((l) => {
    running += l.size;
    totals.push(running);
    return { priceText: l.priceText, sizeText: formatSize(l.size), totalText: formatSize(running) };
  });
  return { rows, totals };
}

/**
 * Turns the top levels into display rows: cumulative totals, depth-bar ratios and the spread.
 * Pure, so the formatting rules are tested without React.
 *
 * Depth bars on both sides share one scale (the larger cumulative total), so a thin side
 * looks thin next to a thick one.
 * The spread is computed in floating point (52933.14 − 52933.13 = 0.010000000002…), then
 * formatted with the exchange's own number of decimals, which removes that noise.
 */
export function buildLadder(view: BookView): Ladder {
  const asks = toRows(view.asks);
  const bids = toRows(view.bids);
  const maxTotal = Math.max(asks.totals.at(-1) ?? 0, bids.totals.at(-1) ?? 0);
  const ratio = (total: number) => (maxTotal > 0 ? total / maxTotal : 0);

  const bestBid = view.bids[0];
  const bestAsk = view.asks[0];
  let spreadText: string | null = null;
  let spreadBpsText: string | null = null;
  if (view.spread !== null && bestBid && bestAsk) {
    const decimals = Math.max(decimalsOf(bestBid.priceText), decimalsOf(bestAsk.priceText));
    spreadText = view.spread.toFixed(decimals);
    const mid = (bestBid.price + bestAsk.price) / 2;
    spreadBpsText = formatBps((view.spread / mid) * 10_000);
  }

  return {
    asks: asks.rows.map((r, i) => ({ ...r, depth: ratio(asks.totals[i] ?? 0) })).reverse(),
    bids: bids.rows.map((r, i) => ({ ...r, depth: ratio(bids.totals[i] ?? 0) })),
    spreadText,
    spreadBpsText,
  };
}

/**
 * A cheap fingerprint of what's visible. If it didn't change, the panel doesn't re-render,
 * even though the book did (most BTC changes are deep levels nobody sees).
 */
export function ladderSignature(view: BookView): string {
  let sig = `${view.productId}|${view.status}|`;
  for (const l of view.asks) sig += `${l.priceText}@${l.sizeText},`;
  sig += "|";
  for (const l of view.bids) sig += `${l.priceText}@${l.sizeText},`;
  return sig;
}
