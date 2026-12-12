"use client";

import { useCallback, useEffect, useState } from "react";
import { type ChartRange, DEFAULT_RANGE, loadCandles, mergeLivePrice, type PricePoint } from "@/lib/chart/candles";
import { useTickerStore } from "@/store/ticker-store";

export type PriceHistoryState =
  | { status: "off" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; points: readonly PricePoint[] };

/** `key` = product + range + retry attempt; a result for another key means "still loading" (derived, not set). */
type Loaded =
  | { key: string; status: "error"; message: string }
  | { key: string; status: "ready"; points: readonly PricePoint[] };

/**
 * Closes for the selected pair over the chosen range (1 hour of 1-minute candles up to 90 days
 * of daily ones): HTTP for the history, then the WebSocket ticker moves the last point. Live data only (simulated prices wouldn't match real history).
 *
 * - A product or range switch aborts the previous request (AbortController), so a slow BTC (or
 *   1-month) response can't overwrite ETH's (or the 1-hour) chart.
 * - After a reconnect the history is refetched in the background (no loading flash).
 * - Live ticks are merged through a store subscription, not a selector + effect: the component
 *   re-renders only when the series actually changed (mergeLivePrice returns the same array
 *   otherwise), with no extra render pass.
 */
export function usePriceHistory(
  productId: string,
  range: ChartRange = DEFAULT_RANGE,
): PriceHistoryState & { retry(): void } {
  const enabled = useTickerStore((s) => s.source === "coinbase");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Bumped when the connection comes back: refetches in the background, keeping the current
  // line on screen, so the gap from the outage is filled with real candles.
  const [refresh, setRefresh] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const key = `${productId}@${range.id}#${attempt}`;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    loadCandles(productId, controller.signal, undefined, range)
      .then((result) => {
        if (controller.signal.aborted) return;
        // A failed background refresh keeps the line we already have.
        setLoaded((prev) =>
          result.status === "error" && prev?.key === key && prev.status === "ready" ? prev : { key, ...result },
        );
      })
      .catch(() => {}); // only an abort lands here: the product changed or the panel unmounted
    return () => controller.abort();
  }, [productId, range, enabled, key, refresh]);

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
        const points = mergeLivePrice(
          prev.points,
          row.price,
          row.exchangeTime || Date.now(),
          range.granularity,
          range.points,
        );
        return points === prev.points ? prev : { ...prev, points };
      });
    };
    merge(useTickerStore.getState().rows[productId]);
    return useTickerStore.subscribe((state, prevState) => {
      const row = state.rows[productId];
      if (row !== prevState.rows[productId]) merge(row);
    });
  }, [productId, range, enabled, ready, key]);

  if (!enabled) return { status: "off", retry };
  if (!loaded || loaded.key !== key) return { status: "loading", retry };
  return { ...loaded, retry };
}
