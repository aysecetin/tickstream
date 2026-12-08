"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { type BookClient, type BookMode, createBookClient } from "@/lib/book/book-client";
import type { BookFeedStats, BookFeedStatus } from "@/lib/book/book-feed";
import { BOOK_VISIBLE_LEVELS, type BookClientState, levelsOf } from "@/lib/book/book-state";
import type { Ladder } from "@/lib/book/ladder";
import type { ReconnectInfo } from "@/lib/feed/source";
import type { FillLevel } from "@/lib/trade/fill";
import { perf, runInFrame } from "@/lib/perf/runtime";
import { useTickerStore } from "@/store/ticker-store";

export const BOOK_LEVELS = BOOK_VISIBLE_LEVELS;

export interface OrderBookState {
  /**
   * "off": the simulator is the data source, so no real book is shown (or connected).
   * "disabled": turned off with `?book=0`, for before/after measurements.
   */
  status: BookFeedStatus | "off" | "disabled";
  productId: string;
  ladder: Ladder | null;
  /** Total levels held (both sides), e.g. 34,000 for BTC-USD. */
  depth: number;
  reconnect: ReconnectInfo | null;
  /**
   * The best `n` levels of one side, read from the live book at call time (copies).
   * Empty unless the book is ready. Used by the order ticket to estimate fills deeper than
   * the 10 levels on screen; the ticket calls it when this state changes or the user types.
   */
  takeLevels(side: "asks" | "bids", n: number): FillLevel[];
}

declare global {
  interface Window {
    /** Read by scripts/measure-book.js (snapshot size and build time). */
    __tickstreamBook?: { readonly stats: BookFeedStats; readonly status: BookFeedStatus; readonly mode: BookMode };
  }
}

/**
 * `?book=0` turns the order book off, so the same live session can be measured with and
 * without it. Read through useSyncExternalStore with a server snapshot of `false`: the server
 * (and the hydration render) can't see the URL, and reading it during render would make the
 * first client render differ from the server HTML (hydration mismatch).
 */
const noSubscription = () => () => {};
function useUrlFlagOff(name: string): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => new URLSearchParams(window.location.search).get(name) === "0",
    () => false,
  );
}

const EMPTY_LADDER: Ladder = { asks: [], bids: [], spreadText: null, spreadBpsText: null };
const noLevels = (): FillLevel[] => [];

function connectingState(): OrderBookState {
  return {
    status: "connecting",
    productId: useTickerStore.getState().selectedProductId,
    ladder: null,
    depth: 0,
    reconnect: null,
    takeLevels: noLevels,
  };
}

/**
 * Owns the order book connection while the source is Coinbase.
 *
 * - The book is built in a Web Worker (book-client.ts); `?bookWorker=0` builds it on the main
 *   thread instead, for before/after measurements. Either way, states arrive as plain data.
 * - A state whose visible part (`key`) didn't change doesn't touch React: most BTC changes are
 *   deep levels. Visible changes are rendered once per animation frame.
 * - The deepest state is kept in a variable, not in React, for the order ticket's estimates.
 * - Selection, the "Drop connection" button and the `online` event reach the feed through
 *   store subscriptions / listeners, without re-rendering anything.
 */
export function useOrderBook(): OrderBookState {
  const disabled = useUrlFlagOff("book");
  const preferWorker = !useUrlFlagOff("bookWorker");
  const coinbase = useTickerStore((s) => s.source === "coinbase");
  const live = coinbase && !disabled;
  const selected = useTickerStore((s) => s.selectedProductId);
  const [state, setState] = useState<OrderBookState>(connectingState);

  useEffect(() => {
    if (!live) return;

    let frame = 0;
    let lastKey = "";
    let latest: BookClientState | null = null;

    /** Reads the newest deep levels, only if they belong to the pair the caller is showing. */
    const takeLevelsFor =
      (productId: string) =>
      (side: "asks" | "bids", n: number): FillLevel[] =>
        latest && latest.status === "ready" && latest.productId === productId ? levelsOf(latest[side], n) : [];

    function flush() {
      frame = 0;
      const s = latest;
      if (!s || s.key === lastKey) return;
      lastKey = s.key;
      runInFrame(() =>
        setState({
          status: s.status,
          productId: s.productId,
          ladder: s.ladder,
          depth: s.depth,
          reconnect: s.reconnect,
          takeLevels: takeLevelsFor(s.productId),
        }),
      );
    }

    const client: BookClient = createBookClient(
      useTickerStore.getState().selectedProductId,
      {
        onState: (s) => {
          latest = s;
          if (s.key !== lastKey && frame === 0) frame = requestAnimationFrame(flush);
        },
        onError: (message) => useTickerStore.getState().setError(`Order book: ${message}`),
        onMainThreadCost: (ms) => perf.recordBusy(ms),
      },
      preferWorker,
    );
    window.__tickstreamBook = {
      get stats() {
        return latest?.stats ?? { snapshots: 0, updates: 0, resyncs: 0, lastSnapshotChars: 0, lastSnapshotMs: 0 };
      },
      get status() {
        return latest?.status ?? "connecting";
      },
      get mode() {
        return client.mode;
      },
    };

    const unsubscribe = useTickerStore.subscribe((s, prev) => {
      if (s.selectedProductId !== prev.selectedProductId) client.setProduct(s.selectedProductId);
      // A real network loss would hit both connections, so the demo button drops both.
      if (s.dropRequests !== prev.dropRequests) client.simulateDrop();
    });
    const onOnline = () => client.retryNow();
    window.addEventListener("online", onOnline);

    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      window.removeEventListener("online", onOnline);
      client.stop();
      delete window.__tickstreamBook;
      // Forget the last ladder. Otherwise, when live data is turned back on, the old book
      // would be shown as "Live" until the new connection's first message: stale data
      // presented as current.
      setState(connectingState());
    };
  }, [live, preferWorker]);

  if (!live) {
    const status = disabled ? "disabled" : "off";
    return { status, productId: selected, ladder: EMPTY_LADDER, depth: 0, reconnect: null, takeLevels: noLevels };
  }
  return state;
}
