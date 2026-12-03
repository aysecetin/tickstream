/**
 * The app's single, clean price-update type.
 * Whatever arrives from the outside world (Coinbase or the simulator)
 * is converted to this before it reaches the rest of the code.
 */
export interface Tick {
  /** e.g. "BTC-USD" */
  productId: string;
  price: number;
  /** Price 24 hours ago; the 24h change % is derived from it. */
  open24h: number;
  /** 24h change in percent, e.g. 2.5 = +2.5% */
  changePct24h: number;
  volume24h: number;
  /** Time the exchange produced the update (ms, epoch). */
  exchangeTime: number;
  /**
   * Time the message reached the browser (performance.now()).
   * We measure "screen latency" against this.
   */
  receivedAt: number;
}

/**
 * Result of parsing a raw WebSocket message.
 * A discriminated union: the `kind` field tells TypeScript which shape we have,
 * so a missing case shows up as a compile error.
 */
export type FeedMessage =
  | { kind: "tick"; tick: Tick }
  | { kind: "subscriptions"; productIds: string[] }
  | { kind: "error"; message: string }
  /** Valid JSON, but a type we don't care about (e.g. heartbeat). */
  | { kind: "ignored"; type: string }
  /** Broken / unexpected data. Reported so we can count it, never thrown. */
  | { kind: "invalid"; reason: string };
