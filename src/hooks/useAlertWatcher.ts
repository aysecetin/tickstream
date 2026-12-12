"use client";

import { useEffect } from "react";
import { findTriggered } from "@/lib/alerts/alerts";
import { formatPrice } from "@/lib/format";
import { rehydrateAlertStore, useAlertStore } from "@/store/alert-store";
import { messages } from "@/store/locale-store";
import { selectStaleSince, useTickerStore } from "@/store/ticker-store";

/**
 * Checks alerts against live prices, for every pair, whether or not the alerts panel is on
 * screen. Mounted once (Dashboard).
 *
 * It subscribes to the store instead of rendering: the check runs at most once per frame
 * (the store updates once per frame) and only looks at pairs whose row changed. Nothing
 * re-renders unless an alert actually fires.
 *
 * Simulated prices never fire an alert, and neither do prices while the connection is lost
 * (there are none, but the guard makes the rule explicit).
 */
export function useAlertWatcher(): void {
  useEffect(() => {
    rehydrateAlertStore();
    return useTickerStore.subscribe((s, prev) => {
      if (s.rows === prev.rows || s.source !== "coinbase" || selectStaleSince(s) !== null) return;
      const { alerts, trigger, browserNotify } = useAlertStore.getState();
      if (!alerts.some((a) => !a.triggered)) return;

      const changed: Record<string, number> = {};
      for (const id in s.rows) {
        const row = s.rows[id];
        if (row && row !== prev.rows[id]) changed[id] = row.price;
      }
      const hits = findTriggered(alerts, changed);
      if (hits.length === 0) return;
      trigger(hits, Date.now());
      if (browserNotify) notify(hits, alerts);
    });
  }, []);
}

function notify(hits: ReadonlyArray<{ id: string; price: number }>, alerts: ReturnType<typeof useAlertStore.getState>["alerts"]) {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    for (const hit of hits) {
      const a = alerts.find((x) => x.id === hit.id);
      if (!a) continue;
      const pair = a.productId.replace("-", "/");
      const t = messages().toasts;
      new Notification(t.alert[a.direction](pair, formatPrice(a.target)), {
        body: t.notification(formatPrice(hit.price)),
        tag: a.id,
      });
    }
  } catch {
    // Some browsers only allow notifications from a service worker; the on-page notice still shows.
  }
}
