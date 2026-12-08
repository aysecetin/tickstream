import type { ReconnectInfo } from "@/lib/net/reconnecting-socket";
import type { FillLevel } from "@/lib/trade/fill";
import type { BookFeed, BookFeedStats, BookFeedStatus } from "./book-feed";
import { buildLadder, type Ladder, ladderSignature } from "./ladder";

/** Ladder rows shown per side. */
export const BOOK_VISIBLE_LEVELS = 10;
/** Levels per side kept for the order ticket: the screen shows 10, a $10k order can reach much deeper. */
export const BOOK_DEEP_LEVELS = 1000;

/** Best levels of one side as parallel arrays (price[i], size[i]); transferable from a Worker. */
export interface DeepSide {
  prices: Float64Array;
  sizes: Float64Array;
}

/**
 * Everything the UI needs from the order book, as plain data. The same shape comes from the
 * Worker (posted) and from the main-thread fallback (built in place), so the UI can't tell them apart.
 */
export interface BookClientState {
  status: BookFeedStatus;
  productId: string;
  /** Display rows, built where the book lives; null unless ready. */
  ladder: Ladder | null;
  /** Total levels held (both sides). */
  depth: number;
  reconnect: ReconnectInfo | null;
  /**
   * Changes when anything visible changes (ladder, status, reconnect attempt). The UI re-renders
   * only when it does; most BTC updates are deep levels nobody sees.
   */
  key: string;
  /** The best levels per side, deep enough for the order ticket's fill estimate. */
  asks: DeepSide;
  bids: DeepSide;
  stats: BookFeedStats;
}

/** Reads the feed's book once: the visible ladder plus `deepLevels` levels per side. */
export function captureState(feed: BookFeed, visibleLevels: number, deepLevels: number): BookClientState {
  const view = feed.book.view(visibleLevels);
  const status = feed.status;
  const ready = status === "ready";
  const empty = (): DeepSide => ({ prices: new Float64Array(0), sizes: new Float64Array(0) });
  return {
    status,
    productId: feed.productId,
    ladder: ready ? buildLadder(view) : null,
    depth: view.depth,
    reconnect: feed.reconnect,
    key: `${ladderSignature(view)}|${status}|${feed.reconnect?.attempt ?? ""}`,
    asks: ready ? feed.book.asks.topArrays(deepLevels) : empty(),
    bids: ready ? feed.book.bids.topArrays(deepLevels) : empty(),
    stats: { ...feed.stats },
  };
}

/** The best `n` levels of a side as objects the fill estimate takes. */
export function levelsOf(side: DeepSide, n: number): FillLevel[] {
  const count = Math.min(n, side.prices.length);
  const levels: FillLevel[] = new Array(count);
  for (let i = 0; i < count; i++) levels[i] = { price: side.prices[i] as number, size: side.sizes[i] as number };
  return levels;
}

/** The arrays to list as transferables when posting a state from a Worker. */
export function transferablesOf(state: BookClientState): ArrayBuffer[] {
  return [state.asks.prices, state.asks.sizes, state.bids.prices, state.bids.sizes].map(
    (a) => a.buffer as ArrayBuffer,
  );
}
