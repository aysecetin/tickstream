"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { type AlertDirection, validateAlert } from "@/lib/alerts/alerts";
import { formatPrice } from "@/lib/format";
import { parseAmount } from "@/lib/trade/fill";
import { useAlertStore } from "@/store/alert-store";
import { useTickerStore } from "@/store/ticker-store";
import { useT } from "@/store/locale-store";
import styles from "./AlertsPanel.module.css";

const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Notification permission, read after mount only (the server has no Notification API). */
type Permission = NotificationPermission | "unsupported";
const noSubscription = () => () => {};
function usePermission(): [Permission, (p: Permission) => void] {
  const initial = useSyncExternalStore<Permission>(
    noSubscription,
    () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission),
    () => "unsupported",
  );
  const [override, setOverride] = useState<Permission | null>(null);
  return [override ?? initial, setOverride];
}

/**
 * Create and manage price alerts for the selected pair; the list shows alerts for every pair.
 * Alerts are checked by useAlertWatcher (mounted in the Dashboard), not here.
 */
export function AlertsPanel() {
  const t = useT();
  const productId = useTickerStore((s) => s.selectedProductId);
  const price = useTickerStore((s) => s.rows[productId]?.price ?? null);
  const live = useTickerStore((s) => s.source === "coinbase");
  const setSource = useTickerStore((s) => s.setSource);
  const { alerts, add, remove, clearTriggered, browserNotify, setBrowserNotify } = useAlertStore();
  const [direction, setDirection] = useState<AlertDirection>("above");
  const [text, setText] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [permission, setPermission] = usePermission();
  const inputId = useId();
  const errorId = useId();
  const [base, quote] = productId.split("-") as [string, string];

  // Switching pairs starts a fresh form.
  const [lastProduct, setLastProduct] = useState(productId);
  if (lastProduct !== productId) {
    setLastProduct(productId);
    setText("");
    setSubmitted(false);
  }

  const active = alerts.filter((a) => !a.triggered);
  const triggered = alerts.filter((a) => a.triggered);
  const target = parseAmount(text);
  // Validate as the user types only after a first submit attempt: no red text while typing.
  const error = validateAlert(direction, target, live ? price : null, active.length, t.problems.alert);
  const showError = submitted && text.trim() !== "" ? error : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (error || target === null || price === null) return;
    add({ productId, direction, target, createdPrice: price });
    setText("");
    setSubmitted(false);
  };

  const enableNotifications = async () => {
    if (typeof Notification === "undefined") return;
    try {
      const result = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
      setPermission(result);
      setBrowserNotify(result === "granted");
    } catch {
      setPermission("denied");
    }
  };

  return (
    <section id="alerts" className={styles.panel} aria-labelledby="alerts-title">
      <header className={styles.header}>
        <h2 id="alerts-title" className={styles.title}>
          {t.alerts.title}
        </h2>
        {active.length > 0 && <span className={styles.count}>{t.alerts.active(active.length)}</span>}
      </header>

      {live ? (
        <form className={styles.form} onSubmit={submit} noValidate>
          <div className={styles.sides} role="group" aria-label={t.alerts.when}>
            <button type="button" aria-pressed={direction === "above"} onClick={() => setDirection("above")}>
              {t.alerts.above}
            </button>
            <button type="button" aria-pressed={direction === "below"} onClick={() => setDirection("below")}>
              {t.alerts.below}
            </button>
          </div>
          <label htmlFor={inputId} className={styles.srOnly}>
            {t.alerts.priceFor(`${base}/${quote}`)}
          </label>
          <input
            id={inputId}
            className={styles.input}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder={price !== null ? formatPrice(price).replace(/,/g, "") : t.alerts.price}
            value={text}
            aria-invalid={showError !== null}
            aria-describedby={showError ? errorId : undefined}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className={styles.add}>
            {t.alerts.add}
          </button>
          <p className={styles.hint}>
            {t.alerts.now(`${base}/${quote}`, price !== null ? formatPrice(price) : "—")}
          </p>
          {showError && (
            <p id={errorId} className={styles.error} role="alert">
              {showError}
            </p>
          )}
        </form>
      ) : (
        <div className={styles.message}>
          <p>{t.alerts.offline}</p>
          <button type="button" className={styles.secondary} onClick={() => setSource("coinbase")}>
            {t.common.switchToLive}
          </button>
        </div>
      )}

      {alerts.length > 0 ? (
        <ul className={styles.list}>
          {[...active, ...triggered].map((a) => (
            <li key={a.id} className={a.triggered ? styles.done : undefined}>
              <span className={styles.what}>
                <strong>{a.productId.split("-")[0]}</strong> {a.direction === "above" ? "≥" : "≤"} {formatPrice(a.target)}
              </span>
              <span className={styles.status}>
                {a.triggered
                  ? t.alerts.hit(time.format(a.triggered.at), formatPrice(a.triggered.price))
                  : t.alerts.setAt(formatPrice(a.createdPrice))}
              </span>
              <button
                type="button"
                className={styles.remove}
                aria-label={t.alerts.remove(a.productId, a.direction, a.target)}
                onClick={() => remove(a.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>{t.alerts.empty}</p>
      )}

      <div className={styles.footer}>
        {permission === "unsupported" ? (
          <span>{t.alerts.onPage}</span>
        ) : permission === "denied" ? (
          <span>{t.alerts.blocked}</span>
        ) : browserNotify && permission === "granted" ? (
          <span>
            {t.alerts.on}{" "}
            <button type="button" className={styles.link} onClick={() => setBrowserNotify(false)}>
              {t.alerts.turnOff}
            </button>
          </span>
        ) : (
          <button type="button" className={styles.link} onClick={enableNotifications}>
            {t.alerts.enable}
          </button>
        )}
        {triggered.length > 0 && (
          <button type="button" className={styles.link} onClick={clearTriggered}>
            {t.alerts.clear}
          </button>
        )}
      </div>
    </section>
  );
}
