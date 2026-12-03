"use client";

import { useEffect, useState } from "react";
import { BookFeed, type BookFeedStatus } from "@/lib/book/book-feed";
import { buildLadder, type Ladder, ladderSignature } from "@/lib/book/ladder";
import type { ReconnectInfo } from "@/lib/feed/source";
import { runInFrame } from "@/lib/perf/runtime";
import { useTickerStore } from "@/store/ticker-store";

export const BOOK_LEVELS = 10;

export interface OrderBookState {
  /** "off": the simulator is the data source, so no real book is shown (or connected). */
  status: BookFeedStatus | "off";
  productId: string;
  ladder: Ladder | null;
  /** Total levels held (both sides), e.g. 34,000 for BTC-USD. */
  depth: number;
  reconnect: ReconnectInfo | null;
}

const EMPTY_LADDER: Ladder = { asks: [], bids: [], spreadText: null, spreadBpsText: null };

function connectingState(): OrderBookState {
  return {
    status: "connecting",
    productId: useTickerStore.getState().selectedProductId,
    ladder: null,
    depth: 0,
    reconnect: null,
  };
}

/**
 * Owns the order book connection while the source is Coinbase.
 *
 * - The feed calls onChange on every message (~15/s for BTC); we schedule at most ONE rAF per
 *   frame and read the book there (same idea as TickBuffer).
 * - In that frame we fingerprint the visible ladder; if it didn't change (most BTC changes are
 *   deep levels), we don't touch React at all.
 * - Selection, the "Drop connection" button and the `online` event reach the feed through
 *   store subscriptions / listeners, without re-rendering anything.
 */
export function useOrderBook(): OrderBookState {
  const live = useTickerStore((s) => s.source === "coinbase");
  const selected = useTickerStore((s) => s.selectedProductId);
  const [state, setState] = useState<OrderBookState>(connectingState);

  useEffect(() => {
    if (!live) return;

    let frame = 0;
    let lastSignature = "";
    let lastStatus = "";
    const feed = new BookFeed(useTickerStore.getState().selectedProductId, {
      onChange: () => {
        if (frame === 0) frame = requestAnimationFrame(flush);
      },
      onError: (message) => useTickerStore.getState().setError(`Order book: ${message}`),
    });

    function flush() {
      frame = 0;
      runInFrame(() => {
        const view = feed.book.view(BOOK_LEVELS);
        const signature = ladderSignature(view);
        const status = feed.status;
        // The signature covers what's visible; status covers connecting/reconnecting changes.
        const statusKey = `${status}|${feed.reconnect?.attempt ?? ""}`;
        if (signature === lastSignature && statusKey === lastStatus) return;
        lastSignature = signature;
        lastStatus = statusKey;
        setState({
          status,
          productId: feed.productId,
          ladder: status === "ready" ? buildLadder(view) : null,
          depth: view.depth,
          reconnect: feed.reconnect,
        });
      });
    }

    const unsubscribe = useTickerStore.subscribe((s, prev) => {
      if (s.selectedProductId !== prev.selectedProductId) feed.setProduct(s.selectedProductId);
      // A real network loss would hit both connections, so the demo button drops both.
      if (s.dropRequests !== prev.dropRequests) feed.simulateDrop();
    });
    const onOnline = () => feed.retryNow();
    window.addEventListener("online", onOnline);

    feed.start();
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      window.removeEventListener("online", onOnline);
      feed.stop();
      // Forget the last ladder. Otherwise, when live data is turned back on, the old book
      // would be shown as "Live" until the new connection's first message: stale data
      // presented as current.
      setState(connectingState());
    };
  }, [live]);

  if (!live) {
    return { status: "off", productId: selected, ladder: EMPTY_LADDER, depth: 0, reconnect: null };
  }
  return state;
}
