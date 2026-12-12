/**
 * Simulated limit orders: "buy 0.01 BTC if it falls to 49,000". Pure rules, no React, no store.
 *
 * An open order reserves what it would spend (USD for a buy, coins for a sell). Balances don't
 * change until it fills; only what's *available* for other orders does.
 *
 * It fills at its limit price, when a live price touches it. A real exchange could fill a little
 * better on a gap; assuming the limit never flatters the result.
 */
import type { TradeSide } from "./fill";
import { MIN_ORDER_USD } from "./fill";

export interface LimitOrder {
  id: number;
  productId: string;
  side: TradeSide;
  /** Coin amount. */
  base: number;
  /** Limit price in USD. */
  price: number;
  createdAt: number;
}

/** Keeps the list readable and the per-frame check trivial. */
export const MAX_OPEN_ORDERS = 20;

export const coinOf = (productId: string) => productId.split("-")[0] ?? productId;

/** What open orders are holding back, per currency. */
export function reservedBalances(orders: readonly LimitOrder[]): Record<string, number> {
  const reserved: Record<string, number> = {};
  for (const o of orders) {
    const currency = o.side === "buy" ? "USD" : coinOf(o.productId);
    reserved[currency] = (reserved[currency] ?? 0) + (o.side === "buy" ? o.base * o.price : o.base);
  }
  return reserved;
}

/** Balance minus what's reserved (never below 0). */
export function availableBalance(
  balances: Readonly<Record<string, number>>,
  orders: readonly LimitOrder[],
  currency: string,
): number {
  const left = (balances[currency] ?? 0) - (reservedBalances(orders)[currency] ?? 0);
  return left < 1e-10 ? 0 : left;
}

/** Coin amount for what the user typed; USD amounts are rounded down so they're never exceeded. */
export function limitBaseAmount(unit: "quote" | "base", amount: number, price: number): number {
  return unit === "base" ? amount : Math.floor((amount / price) * 1e8) / 1e8;
}

export interface LimitContext {
  side: TradeSide;
  price: number | null;
  /** Coin amount (see limitBaseAmount), or null if the amount isn't a number. */
  base: number | null;
  /** Latest live price of the pair, or null without one. */
  currentPrice: number | null;
  availableUsd: number;
  availableBase: number;
  baseSymbol: string;
  openCount: number;
}

/**
 * The first problem with a new limit order, in words the user can act on, or null. An order that
 * would fill the moment it's placed isn't what "limit" means: say so (same rule as alerts).
 */
export function validateLimit(ctx: LimitContext): string | null {
  const { side, price, base, currentPrice } = ctx;
  if (currentPrice === null) return "Waiting for a live price for this pair.";
  if (price === null) return "Enter a limit price.";
  if (price <= 0) return "Enter a limit price greater than zero.";
  if (base === null) return "Enter an amount, e.g. 250 or 0.01.";
  if (side === "buy" && price >= currentPrice) {
    return "A buy limit goes below the current price. To buy now, use a market order.";
  }
  if (side === "sell" && price <= currentPrice) {
    return "A sell limit goes above the current price. To sell now, use a market order.";
  }
  if (base <= 0) return "Enter an amount greater than zero.";
  if (base * price < MIN_ORDER_USD) return `Minimum order is $${MIN_ORDER_USD}.`;
  if (side === "buy" && base * price > ctx.availableUsd + 1e-9) return "Not enough available USD.";
  if (side === "sell" && base > ctx.availableBase + 1e-12) return `Not enough available ${ctx.baseSymbol}.`;
  if (ctx.openCount >= MAX_OPEN_ORDERS) return `You can have up to ${MAX_OPEN_ORDERS} open orders.`;
  return null;
}

/** Touching the limit counts. */
export function isCrossed(order: Pick<LimitOrder, "side" | "price">, price: number): boolean {
  return order.side === "buy" ? price <= order.price : price >= order.price;
}

/**
 * Ids of the open orders these prices fill, oldest first. `prices` only needs the pairs that
 * changed; orders for other pairs are left alone.
 */
export function findFillable(orders: readonly LimitOrder[], prices: Readonly<Record<string, number>>): number[] {
  return orders
    .filter((o) => {
      const price = prices[o.productId];
      return price !== undefined && price > 0 && isCrossed(o, price);
    })
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((o) => o.id);
}
