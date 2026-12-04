/**
 * Price alerts: "tell me when BTC goes above 52,000". Pure rules, tested without React.
 */

export type AlertDirection = "above" | "below";

export interface PriceAlert {
  id: string;
  productId: string;
  direction: AlertDirection;
  target: number;
  /** Price when the alert was created, shown for context. */
  createdPrice: number;
  createdAt: number;
  /** Set once, when the live price reaches the target. A triggered alert never fires again. */
  triggered: { at: number; price: number } | null;
}

/** Enough for a watchlist of 20; keeps the list readable and the per-frame check trivial. */
export const MAX_ALERTS = 20;

/**
 * Problem with a new alert, or null. An alert whose condition is already true would fire
 * the moment it's created, which is never what the user meant: say so instead.
 */
export function validateAlert(
  direction: AlertDirection,
  target: number | null,
  currentPrice: number | null,
  activeCount: number,
): string | null {
  if (currentPrice === null) return "Waiting for a live price for this pair.";
  if (target === null) return "Enter a price, e.g. 52000 or 0.85.";
  if (target <= 0) return "Enter a price greater than zero.";
  if (direction === "above" && target <= currentPrice) {
    return "That's not above the current price. Pick a higher price, or choose “Below”.";
  }
  if (direction === "below" && target >= currentPrice) {
    return "That's not below the current price. Pick a lower price, or choose “Above”.";
  }
  if (activeCount >= MAX_ALERTS) return `You can have up to ${MAX_ALERTS} active alerts.`;
  return null;
}

/** True when `price` meets the alert's condition. Touching the target counts. */
export function isMet(alert: Pick<PriceAlert, "direction" | "target">, price: number): boolean {
  return alert.direction === "above" ? price >= alert.target : price <= alert.target;
}

/**
 * Which active alerts fire for these prices. `prices` only needs the pairs that changed;
 * an alert for a pair that isn't in it is left alone.
 */
export function findTriggered(
  alerts: readonly PriceAlert[],
  prices: Readonly<Record<string, number>>,
): Array<{ id: string; price: number }> {
  const hits: Array<{ id: string; price: number }> = [];
  for (const a of alerts) {
    if (a.triggered) continue;
    const price = prices[a.productId];
    if (price !== undefined && isMet(a, price)) hits.push({ id: a.id, price });
  }
  return hits;
}
