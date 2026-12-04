/**
 * Simulated market orders: how a market order would fill against the live order book, and
 * whether it's allowed. Pure functions, no React, no store, so every rule is unit-tested.
 *
 * Nothing is sent anywhere. The "fill" is an estimate against the levels we hold locally,
 * which is also what a real exchange UI shows before you confirm.
 */

export type TradeSide = "buy" | "sell";
/** What the amount the user typed is measured in: quote = USD, base = the coin (BTC). */
export type AmountUnit = "quote" | "base";

/** A price level as the fill walk needs it (Level from the book satisfies this). */
export interface FillLevel {
  price: number;
  size: number;
}

export interface FillEstimate {
  side: TradeSide;
  /** Coin amount that would change hands. */
  base: number;
  /** USD that would change hands. */
  quote: number;
  /** quote ÷ base. null if nothing fills. */
  avgPrice: number | null;
  /** Best price on the side we take from (first level). */
  bestPrice: number | null;
  /** Last (worst) price level the order reaches. */
  worstPrice: number | null;
  /** How much worse the average is than the best price, in basis points (≥ 0). */
  impactBps: number | null;
  levelsUsed: number;
  /** False when the levels we were given run out before the amount is filled. */
  complete: boolean;
}

/**
 * Walks the side a market order takes from: a buy consumes asks (lowest first), a sell
 * consumes bids (highest first). `levels` must already be in that order (best first), which
 * is how the book returns them.
 *
 * The amount can be in USD or in coins; the walk stops at whichever limit it's given and
 * takes a partial slice of the last level.
 */
export function estimateMarketFill(
  levels: readonly FillLevel[],
  side: TradeSide,
  unit: AmountUnit,
  amount: number,
): FillEstimate {
  let base = 0;
  let quote = 0;
  let levelsUsed = 0;
  let worstPrice: number | null = null;
  const bestPrice = levels[0]?.price ?? null;
  let remaining = amount > 0 && Number.isFinite(amount) ? amount : 0;

  for (const level of levels) {
    if (remaining <= 0) break;
    if (!(level.price > 0) || !(level.size > 0)) continue;
    const levelQuote = level.price * level.size;
    const takeBase =
      unit === "base" ? Math.min(level.size, remaining) : Math.min(level.size, remaining / level.price);
    const takeQuote = unit === "base" ? takeBase * level.price : Math.min(levelQuote, remaining);
    base += takeBase;
    quote += takeQuote;
    remaining -= unit === "base" ? takeBase : takeQuote;
    levelsUsed++;
    worstPrice = level.price;
  }

  // Floating-point dust (1e-12 of a coin) shouldn't make an order look incomplete.
  const complete = amount > 0 && remaining <= amount * 1e-9;
  const avgPrice = base > 0 ? quote / base : null;
  let impactBps: number | null = null;
  if (avgPrice !== null && bestPrice !== null) {
    const worse = side === "buy" ? avgPrice - bestPrice : bestPrice - avgPrice;
    impactBps = Math.max(0, (worse / bestPrice) * 10_000);
  }
  return { side, base, quote, avgPrice, bestPrice, worstPrice, impactBps, levelsUsed, complete };
}

/** Smallest order we accept, in USD (Coinbase's own minimums are around $1). */
export const MIN_ORDER_USD = 1;

export interface OrderContext {
  side: TradeSide;
  /** Parsed amount, or null if the input isn't a number. */
  amount: number | null;
  estimate: FillEstimate;
  /** Available USD (for buys) and available coins (for sells). */
  usdBalance: number;
  baseBalance: number;
  baseSymbol: string;
}

/**
 * The first problem with the order, in words the user can act on, or null if it can go ahead.
 * Market availability (book syncing, connection lost, simulator) is handled by the panel
 * before this runs: those disable the whole form, not just the button.
 */
export function validateOrder(ctx: OrderContext): string | null {
  const { side, amount, estimate, usdBalance, baseBalance, baseSymbol } = ctx;
  if (amount === null) return "Enter a number, e.g. 250 or 0.01.";
  if (amount <= 0) return "Enter an amount greater than zero.";
  if (!estimate.complete) return "Not enough liquidity in the order book for this amount.";
  if (estimate.quote < MIN_ORDER_USD) return `Minimum order is $${MIN_ORDER_USD}.`;
  if (side === "buy" && estimate.quote > usdBalance + 1e-9) {
    return "Not enough USD in your simulated balance.";
  }
  if (side === "sell" && estimate.base > baseBalance + 1e-12) {
    return `Not enough ${baseSymbol} in your simulated balance.`;
  }
  return null;
}

/**
 * Parses what the user typed. Accepts "1,5" and "1.5" (Turkish and English decimal marks),
 * ignores spaces; rejects anything else instead of guessing ("1.000,5" → null).
 */
export function parseAmount(text: string): number | null {
  const t = text.trim().replace(/\s/g, "");
  if (t === "") return null;
  if (!/^\d*[.,]?\d*$/.test(t) || t === "." || t === ",") return null;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
