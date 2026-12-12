"use client";

import { useEffect } from "react";
import { findFillable } from "@/lib/trade/limit";
import { selectStaleSince, type TickRow, useTickerStore } from "@/store/ticker-store";
import { rehydrateTradeStore, TRADE_STORAGE_KEY, useTradeStore } from "@/store/trade-store";

type TickerSnapshot = ReturnType<typeof useTickerStore.getState>;

/**
 * The prices an order may fill at: pairs whose row just changed, and only from a live, connected
 * Coinbase feed. Simulated and stale prices never fill anything.
 */
export function liveChanges(
  s: Pick<TickerSnapshot, "rows" | "source" | "status" | "offlineSince" | "lastLiveAt">,
  prev: { rows: Record<string, TickRow> },
): Record<string, number> {
  const changed: Record<string, number> = {};
  if (s.rows === prev.rows || s.source !== "coinbase" || s.status !== "open") return changed;
  if (selectStaleSince(s as TickerSnapshot) !== null) return changed;
  for (const id in s.rows) {
    const row = s.rows[id];
    if (row && row !== prev.rows[id]) changed[id] = row.price;
  }
  return changed;
}

/**
 * Fills open limit orders when a live price reaches them. Mounted once (Dashboard), so it works
 * whichever pair is selected. Same shape as useAlertWatcher: a store subscription, only changed
 * pairs, and never on simulated or stale prices.
 *
 * Only while this page is open: nothing runs on a server.
 */
export function useLimitOrderWatcher(): void {
  useEffect(() => {
    rehydrateTradeStore();
    // Another tab placed, cancelled or filled an order: reload, so this tab can't bring a
    // cancelled order back or fill one twice from its old copy.
    const onStorage = (e: StorageEvent) => {
      if (e.key === TRADE_STORAGE_KEY) rehydrateTradeStore();
    };
    window.addEventListener("storage", onStorage);
    const unsubscribe = useTickerStore.subscribe((s, prev) => {
      const { openOrders, fillLimits } = useTradeStore.getState();
      if (openOrders.length === 0) return;
      const ids = findFillable(openOrders, liveChanges(s, prev));
      if (ids.length > 0) fillLimits(ids);
    });
    return () => {
      window.removeEventListener("storage", onStorage);
      unsubscribe();
    };
  }, []);
}
