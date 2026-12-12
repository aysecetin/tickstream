"use client";

import { useEffect } from "react";
import { formatPrice } from "@/lib/format";
import { useAlertStore } from "@/store/alert-store";
import { useTradeStore } from "@/store/trade-store";
import styles from "./AlertsPanel.module.css";

const AUTO_DISMISS_MS = 12_000;

/** On-page notices for fired alerts and filled limit orders, bottom right. Each closes after 12 s. */
export function AlertToasts() {
  const toasts = useAlertStore((s) => s.toasts);
  const alerts = useAlertStore((s) => s.alerts);
  const dismiss = useAlertStore((s) => s.dismissToast);
  const fills = useTradeStore((s) => s.fillNotices);
  const dismissFill = useTradeStore((s) => s.dismissFillNotice);

  useEffect(() => {
    if (fills.length === 0) return;
    const timers = fills.map((f) => setTimeout(() => dismissFill(f.id), AUTO_DISMISS_MS));
    return () => timers.forEach(clearTimeout);
  }, [fills, dismissFill]);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) => setTimeout(() => dismiss(t.id), AUTO_DISMISS_MS));
    return () => timers.forEach(clearTimeout);
  }, [toasts, dismiss]);

  return (
    <div className={styles.toasts} role="status" aria-live="polite">
      {fills.map((f) => (
        <div key={f.id} className={styles.toast} data-direction={f.side === "buy" ? "above" : "below"}>
          <div>
            <strong>
              Limit {f.side} filled: {f.productId.replace("-", "/")} at {formatPrice(f.avgPrice)}
            </strong>
            <span>Simulated order · live Coinbase price</span>
          </div>
          <button type="button" aria-label="Dismiss" onClick={() => dismissFill(f.id)}>
            ×
          </button>
        </div>
      ))}
      {toasts.map((t) => {
        const a = alerts.find((x) => x.id === t.id);
        if (!a?.triggered) return null;
        const [base, quote] = a.productId.split("-");
        return (
          <div key={t.id} className={styles.toast} data-direction={a.direction}>
            <div>
              <strong>
                {base}/{quote} {a.direction === "above" ? "rose above" : "fell below"} {formatPrice(a.target)}
              </strong>
              <span>Now {formatPrice(a.triggered.price)} · live Coinbase price</span>
            </div>
            <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
