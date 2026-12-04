/**
 * Portfolio math for the simulated account: average-cost basis and profit/loss.
 * Pure functions, no React, no store.
 *
 * A cost of `null` means "unknown" (coins bought before cost tracking existed). Unknown stays
 * unknown until the position is closed: guessing a cost would invent a profit or a loss.
 */
import type { TradeSide } from "./fill";

export interface CostUpdate {
  /** Total USD paid for the coins still held; null if unknown. */
  cost: number | null;
  /** Profit/loss locked in by this fill: 0 for a buy, null if it can't be known. */
  realized: number | null;
}

/** Cost basis after a fill. `heldQty` is the amount held before it. */
export function applyFillToCost(
  heldQty: number,
  heldCost: number | null,
  fill: { side: TradeSide; base: number; quote: number },
): CostUpdate {
  if (fill.side === "buy") {
    if (heldQty <= 0) return { cost: fill.quote, realized: 0 };
    return { cost: heldCost === null ? null : heldCost + fill.quote, realized: 0 };
  }
  if (heldCost === null || heldQty <= 0) return { cost: null, realized: null };
  // Average cost: selling a share of the coins removes the same share of the cost.
  const sold = heldCost * Math.min(1, fill.base / heldQty);
  return { cost: heldCost - sold, realized: fill.quote - sold };
}

export interface PositionValue {
  avgCost: number | null;
  value: number | null;
  /** Unrealized profit/loss in USD and percent; null without both a price and a cost. */
  pnl: number | null;
  pnlPct: number | null;
}

export function valuePosition(qty: number, cost: number | null, price: number | null): PositionValue {
  const avgCost = cost !== null && qty > 0 ? cost / qty : null;
  const value = price === null ? null : qty * price;
  const pnl = value === null || cost === null ? null : value - cost;
  const pnlPct = pnl === null || cost === null || cost <= 0 ? null : (pnl / cost) * 100;
  return { avgCost, value, pnl, pnlPct };
}

/** Coins currently held (everything but cash with a non-zero balance). */
export function heldCoins(balances: Record<string, number>): string[] {
  return Object.keys(balances).filter((k) => k !== "USD" && (balances[k] ?? 0) > 0);
}

/** Cash plus holdings at the given prices. null if any held coin has no price: a partial sum would look like a loss. */
export function totalEquity(
  balances: Record<string, number>,
  priceOf: (coin: string) => number | null,
): number | null {
  let total = balances.USD ?? 0;
  for (const coin of heldCoins(balances)) {
    const price = priceOf(coin);
    if (price === null) return null;
    total += (balances[coin] ?? 0) * price;
  }
  return total;
}
