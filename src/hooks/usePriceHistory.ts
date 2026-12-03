"use client";

import { useCallback, useEffect, useState } from "react";
import { candlesUrl, mergeLivePrice, parseCandles, type PricePoint } from "@/lib/chart/candles";
import { useTickerStore } from "@/store/ticker-store";

export type PriceHistoryState =
  | { status: "off" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; points: readonly PricePoint[] };

/** `key` = product + retry attempt; a result for another key means "still loading" (derived, not set). */
type Loaded =
  | { key: string; status: "error"; message: string }
  | { key: string; status: "ready"; points: readonly PricePoint[] };

/**
 * Last ~25 h of 5-minute closes for the selected pair: HTTP for the history, then the WebSocket
 * ticker moves the last point. Live data only (simulated prices wouldn't match real history).
 *
 * - A product switch aborts the previous request (AbortController), so a slow BTC response
 *   can't overwrite ETH's chart.
 * - After a reconnect the history is refetched in the background (no loading flash).
 * - Live ticks are merged through a store subscription, not a selector + effect: the component
 *   re-renders only when the series actually changed (mergeLivePrice returns the same array
 *   otherwise), with no extra render pass.
 */
export function usePriceHistory(productId: string): PriceHistoryState & { retry(): void } {
  const enabled = useTickerStore((s) => s.source === "coinbase");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Bumped when the connection comes back: refetches in the background, keeping the current
  // line on screen, so the gap from the outage is filled with real candles.
  const [refresh, setRefresh] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const key = `${productId}#${attempt}`;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch(candlesUrl(productId), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Coinbase returned HTTP ${res.status}`);
        const points = parseCandles(await res.json());
        if (!points) throw new Error("Unexpected response from Coinbase");
        setLoaded({ key, status: "ready", points });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const message = err instanceof TypeError ? "Network error" : err instanceof Error ? err.message : String(err);
        // A failed background refresh keeps the line we already have.
        setLoaded((prev) => (prev?.key === key && prev.status === "ready" ? prev : { key, status: "error", message }));
      });
    return () => controller.abort();
  }, [productId, enabled, key, refresh]);

  useEffect(
    () =>
      useTickerStore.subscribe((state, prev) => {
        // Only a REconnect (we had live data before), not the first connect after page load.
        if (state.status === "open" && prev.status !== "open" && prev.lastLiveAt !== null) setRefresh((r) => r + 1);
      }),
    [],
  );

  const ready = loaded?.status === "ready" && loaded.key === key;
  useEffect(() => {
    if (!enabled || !ready) return;
    const merge = (row: { price: number; exchangeTime: number } | undefined) => {
      if (!row) return;
      setLoaded((prev) => {
        if (prev?.status !== "ready" || prev.key !== key) return prev;
        const points = mergeLivePrice(prev.points, row.price, row.exchangeTime || Date.now());
        return points === prev.points ? prev : { ...prev, points };
      });
    };
    merge(useTickerStore.getState().rows[productId]);
    return useTickerStore.subscribe((state, prevState) => {
      const row = state.rows[productId];
      if (row !== prevState.rows[productId]) merge(row);
    });
  }, [productId, enabled, ready, key]);

  if (!enabled) return { status: "off", retry };
  if (!loaded || loaded.key !== key) return { status: "loading", retry };
  return { ...loaded, retry };
}
