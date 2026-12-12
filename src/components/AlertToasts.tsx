"use client";

import { useEffect } from "react";
import { formatPrice } from "@/lib/format";
import { useAlertStore } from "@/store/alert-store";
import { useTradeStore } from "@/store/trade-store";
import { useT } from "@/store/locale-store";
import styles from "./AlertsPanel.module.css";

const AUTO_DISMISS_MS = 12_000;

/** On-page notices for fired alerts and filled limit orders, bottom right. Each closes after 12 s. */
export function AlertToasts() {
  const t = useT();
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
              {t.toasts.limitFilled[f.side](f.productId.replace("-", "/"), formatPrice(f.avgPrice))}
            </strong>
            <span>{t.toasts.limitNote}</span>
          </div>
          <button type="button" aria-label={t.toasts.dismiss} onClick={() => dismissFill(f.id)}>
            ×
          </button>
        </div>
      ))}
      {toasts.map((toast) => {
        const a = alerts.find((x) => x.id === toast.id);
        if (!a?.triggered) return null;
        const [base, quote] = a.productId.split("-");
        return (
          <div key={toast.id} className={styles.toast} data-direction={a.direction}>
            <div>
              <strong>
                {t.toasts.alert[a.direction](`${base}/${quote}`, formatPrice(a.target))}
              </strong>
              <span>{t.toasts.now(formatPrice(a.triggered.price))}</span>
            </div>
            <button type="button" aria-label={t.toasts.dismiss} onClick={() => dismiss(toast.id)}>
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
