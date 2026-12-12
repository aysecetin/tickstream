"use client";

import { useId, useState } from "react";
import { formatPrice, formatUsd } from "@/lib/format";
import { type AmountUnit, parseAmount, type TradeSide } from "@/lib/trade/fill";
import { availableBalance, limitBaseAmount, validateLimit } from "@/lib/trade/limit";
import { selectStaleSince, useTickerStore } from "@/store/ticker-store";
import { useTradeStore } from "@/store/trade-store";
import styles from "./OrderTicket.module.css";

const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });

/**
 * The limit-order side of the ticket. Keyed by pair and side by the parent, so switching either
 * starts an empty form. Needs a live price, not the order book: nothing fills at placement.
 */
export function LimitForm({ productId, side }: { productId: string; side: TradeSide }) {
  const [base, quote] = productId.split("-") as [string, string];
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  const current = useTickerStore((s) => (s.source === "coinbase" ? (s.rows[productId]?.price ?? null) : null));
  const balances = useTradeStore((s) => s.balances);
  const openOrders = useTradeStore((s) => s.openOrders);
  const placeLimit = useTradeStore((s) => s.placeLimit);

  const [unit, setUnit] = useState<AmountUnit>(side === "buy" ? "quote" : "base");
  const [priceText, setPriceText] = useState("");
  const [amountText, setAmountText] = useState("");
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [placed, setPlaced] = useState(false);
  const priceId = useId();
  const amountId = useId();
  const errorId = useId();

  const availableUsd = availableBalance(balances, openOrders, "USD");
  const availableBase = availableBalance(balances, openOrders, base);
  const price = parseAmount(priceText);
  const amount = parseAmount(amountText);
  const size = amount !== null && price !== null && price > 0 ? limitBaseAmount(unit, amount, price) : null;
  const ready = current !== null && !stale;

  const context = {
    side,
    price,
    base: size,
    currentPrice: current,
    availableUsd,
    availableBase,
    baseSymbol: base,
    openCount: openOrders.length,
  };
  const touched = priceText.trim() !== "" && amountText.trim() !== "";
  const error = ready && touched ? validateLimit(context) : null;
  const canReview = ready && touched && error === null && size !== null;

  /** 25/50/75/100% of what's available, in the unit shown. */
  const fill = (fraction: number) => {
    let value: number | null = null;
    if (side === "buy") {
      if (unit === "quote") value = availableUsd * fraction;
      else if (price !== null && price > 0) value = (availableUsd * fraction) / price;
    } else if (unit === "base") value = availableBase * fraction;
    else if (price !== null) value = availableBase * fraction * price;
    if (value === null || value <= 0) return;
    const decimals = unit === "quote" ? 2 : fraction === 1 ? 12 : 8;
    const f = 10 ** decimals;
    setAmountText((Math.floor(value * f) / f).toFixed(decimals).replace(/\.?0+$/, ""));
    setStep("edit");
  };

  const confirm = () => {
    // The price moved while the user read the summary: an order that would fill now is refused.
    if (price === null || size === null || validateLimit(context) !== null) {
      setStep("edit");
      return;
    }
    placeLimit({ productId, side, base: size, price });
    setPriceText("");
    setAmountText("");
    setStep("edit");
    setPlaced(true);
  };

  const pay = side === "buy";
  const edited = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    setPlaced(false);
  };

  if (step === "review" && price !== null && size !== null) {
    return (
      <div className={styles.review}>
        <p className={styles.reviewTitle}>
          Limit {side} · {coins.format(size)} {base}
        </p>
        <dl className={styles.estimate}>
          <div>
            <dt>Limit price</dt>
            <dd>{formatPrice(price)}</dd>
          </div>
          <div>
            <dt>{pay ? "Total cost" : "Total received"}</dt>
            <dd>{formatUsd(size * price)}</dd>
          </div>
        </dl>
        <p className={styles.muted}>
          Play money only. Fills at {formatPrice(price)} when the live price {pay ? "falls" : "rises"} to it, and only
          while this page is open.
        </p>
        <div className={styles.reviewActions}>
          <button type="button" className={styles.secondary} onClick={() => setStep("edit")}>
            Back
          </button>
          <button type="button" className={pay ? styles.primaryBuy : styles.primarySell} onClick={confirm}>
            Place limit {side}
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={priceId}>Limit price ({quote})</label>
          {current !== null && <span>now {formatPrice(current)}</span>}
        </div>
        <input
          id={priceId}
          className={styles.input}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={pay ? "below the current price" : "above the current price"}
          value={priceText}
          disabled={!ready}
          onChange={edited(setPriceText)}
        />
      </div>

      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={amountId}>
            {pay ? (unit === "quote" ? "Spend" : "Buy") : "Sell"} ({unit === "quote" ? quote : base})
          </label>
          <button
            type="button"
            className={styles.link}
            onClick={() => {
              setUnit(unit === "quote" ? "base" : "quote");
              setAmountText("");
            }}
          >
            Enter in {unit === "quote" ? base : quote}
          </button>
        </div>
        <input
          id={amountId}
          className={styles.input}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={unit === "quote" ? "e.g. 250" : "e.g. 0.01"}
          value={amountText}
          disabled={!ready}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          onChange={edited(setAmountText)}
        />
        <div className={styles.quick}>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <button key={f} type="button" disabled={!ready} onClick={() => fill(f)}>
              {f === 1 ? "Max" : `${f * 100}%`}
            </button>
          ))}
        </div>
      </div>

      <p className={styles.available}>
        Available: <strong>{pay ? formatUsd(availableUsd) : `${coins.format(availableBase)} ${base}`}</strong>
      </p>

      {!ready && (
        <p className={styles.waiting} role="status">
          {stale ? "Paused: no connection. Orders need a live price." : "Waiting for a live price…"}
        </p>
      )}
      {error && (
        <p id={errorId} className={styles.error} role="alert">
          {error}
        </p>
      )}

      <button
        type="button"
        className={pay ? styles.primaryBuy : styles.primarySell}
        disabled={!canReview}
        onClick={() => setStep("review")}
      >
        Review limit {side}
      </button>

      {placed && (
        <p className={styles.success} role="status">
          Limit order placed. It&apos;s listed under open orders.
        </p>
      )}
    </>
  );
}
