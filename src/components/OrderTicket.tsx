"use client";

import { useEffect, useId, useMemo, useState } from "react";
import type { OrderBookState } from "@/hooks/useOrderBook";
import { formatPrice } from "@/lib/format";
import { availableBalance } from "@/lib/trade/limit";
import {
  type AmountUnit,
  estimateMarketFill,
  type FillEstimate,
  parseAmount,
  type TradeSide,
  validateOrder,
} from "@/lib/trade/fill";
import { selectStaleSince, useTickerStore } from "@/store/ticker-store";
import { rehydrateTradeStore, type SimOrder, useTradeStore } from "@/store/trade-store";
import { LimitForm } from "./LimitForm";
import { OpenOrders } from "./OpenOrders";
import styles from "./OrderTicket.module.css";

/** Levels read for an estimate. The screen shows 10; a $10k order can reach much deeper. */
const ESTIMATE_LEVELS = 1000;

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

const fmtBps = (bps: number) => (bps > 0 && bps < 0.005 ? "<0.01" : bps.toFixed(2));

/**
 * Simulated order ticket: market orders here, limit orders in LimitForm. A market order estimates the fill against the live order book, validates
 * against a play-money balance, asks for confirmation, then updates that balance.
 * Nothing is sent to Coinbase or anywhere else; every surface says "simulated".
 */
export function OrderTicket({ book }: { book: OrderBookState }) {
  const [base, quote] = book.productId.split("-") as [string, string];
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  const setSource = useTickerStore((s) => s.setSource);
  const balances = useTradeStore((s) => s.balances);
  const openOrders = useTradeStore((s) => s.openOrders);
  const orders = useTradeStore((s) => s.orders);
  const execute = useTradeStore((s) => s.execute);
  const reset = useTradeStore((s) => s.reset);

  const [type, setType] = useState<"market" | "limit">("market");
  const [side, setSide] = useState<TradeSide>("buy");
  const [unit, setUnit] = useState<AmountUnit>("quote");
  const [text, setText] = useState("");
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [result, setResult] = useState<SimOrder | null>(null);
  const inputId = useId();
  const errorId = useId();

  useEffect(() => rehydrateTradeStore(), []);

  // A different pair is a different order: start over.
  const [lastProduct, setLastProduct] = useState(book.productId);
  if (lastProduct !== book.productId) {
    setLastProduct(book.productId);
    setText("");
    setStep("edit");
    setResult(null);
  }

  // Funds held by open limit orders can't be spent twice.
  const usdBalance = availableBalance(balances, openOrders, "USD");
  const baseBalance = availableBalance(balances, openOrders, base);
  const amount = parseAmount(text);
  const ready = book.status === "ready" && !stale;

  // Recomputed when the book's visible top changes (book is a new object) or the input changes.
  const estimate: FillEstimate | null = useMemo(() => {
    if (!ready || amount === null || amount <= 0) return null;
    const levels = book.takeLevels(side === "buy" ? "asks" : "bids", ESTIMATE_LEVELS);
    return estimateMarketFill(levels, side, unit, amount);
  }, [book, ready, side, unit, amount]);

  // No message for an empty field or while the market isn't available (that has its own line).
  let error: string | null = null;
  if (ready && text.trim() !== "") {
    if (amount === null) error = "Enter a number, e.g. 250 or 0.01.";
    else if (amount <= 0) error = "Enter an amount greater than zero.";
    else if (estimate) error = validateOrder({ side, amount, estimate, usdBalance, baseBalance, baseSymbol: base });
  }
  const canReview = ready && estimate !== null && error === null;

  const chooseSide = (next: TradeSide) => {
    setSide(next);
    setUnit(next === "buy" ? "quote" : "base"); // buy by USD, sell by coins: what people usually mean
    setText("");
    setStep("edit");
  };

  /** 25/50/75/100% of what's available, in the unit shown. Approximate in the "other" unit. */
  const fill = (fraction: number) => {
    const levels = book.takeLevels(side === "buy" ? "asks" : "bids", 1);
    const best = levels[0]?.price;
    let value: number | null = null;
    if (side === "buy") value = unit === "quote" ? usdBalance * fraction : best ? (usdBalance * fraction) / best : null;
    else value = unit === "base" ? baseBalance * fraction : best ? baseBalance * fraction * best : null;
    if (value === null || value <= 0) return;
    // Round down so "Max" never asks for a hair more than the balance. Coins get 12 decimals on
    // Max so selling "all" leaves nothing behind (the store rounds anything below 1e-10 to 0).
    const decimals = unit === "quote" ? 2 : fraction === 1 ? 12 : 8;
    const f = 10 ** decimals;
    setText((Math.floor(value * f) / f).toFixed(decimals).replace(/\.?0+$/, ""));
    setStep("edit");
  };

  const confirm = () => {
    // Re-estimate against the book as it is now: it may have moved while the user read the summary.
    if (amount === null) return;
    const fresh = estimateMarketFill(
      book.takeLevels(side === "buy" ? "asks" : "bids", ESTIMATE_LEVELS),
      side,
      unit,
      amount,
    );
    const problem = validateOrder({ side, amount, estimate: fresh, usdBalance, baseBalance, baseSymbol: base });
    if (problem || fresh.avgPrice === null) {
      setStep("edit");
      return;
    }
    setResult(execute({ productId: book.productId, side, base: fresh.base, quote: fresh.quote, avgPrice: fresh.avgPrice }));
    setText("");
    setStep("edit");
  };

  const header = (
    <header className={styles.header}>
      <h2 className={styles.title}>
        Trade <span className={styles.pair}>{base}/{quote}</span>
      </h2>
      <span className={styles.simTag}>Simulated</span>
    </header>
  );

  if (book.status === "off" || book.status === "disabled") {
    return (
      <section id="trade" className={styles.panel} aria-label="Simulated trading">
        {header}
        <div className={styles.message}>
          <p>Simulated trading fills against the live order book, so it&apos;s off while {book.status === "off" ? "prices are simulated" : "the order book is disabled"}.</p>
          {book.status === "off" && (
            <button type="button" className={styles.secondary} onClick={() => setSource("coinbase")}>
              Switch to Coinbase (live)
            </button>
          )}
        </div>
        <OpenOrders />
      </section>
    );
  }

  const pay = side === "buy";
  return (
    <section id="trade" className={styles.panel} aria-label="Simulated trading">
      {header}

      <div className={styles.sides} role="group" aria-label="Order side">
        <button type="button" className={styles.buy} aria-pressed={side === "buy"} onClick={() => chooseSide("buy")}>
          Buy
        </button>
        <button type="button" className={styles.sell} aria-pressed={side === "sell"} onClick={() => chooseSide("sell")}>
          Sell
        </button>
      </div>

      <div className={styles.types} role="group" aria-label="Order type">
        <button type="button" aria-pressed={type === "market"} onClick={() => setType("market")}>
          Market
        </button>
        <button type="button" aria-pressed={type === "limit"} onClick={() => setType("limit")}>
          Limit
        </button>
      </div>

      {type === "limit" ? (
        <LimitForm key={`${book.productId}-${side}`} productId={book.productId} side={side} />
      ) : step === "edit" ? (
        <>
          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label htmlFor={inputId}>
                {pay ? (unit === "quote" ? "Spend" : "Buy") : "Sell"} ({unit === "quote" ? quote : base})
              </label>
              <button
                type="button"
                className={styles.link}
                onClick={() => {
                  setUnit(unit === "quote" ? "base" : "quote");
                  setText("");
                }}
              >
                Enter in {unit === "quote" ? base : quote}
              </button>
            </div>
            <input
              id={inputId}
              className={styles.input}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder={unit === "quote" ? "e.g. 250" : "e.g. 0.01"}
              value={text}
              disabled={!ready}
              aria-invalid={error !== null}
              aria-describedby={error ? errorId : undefined}
              onChange={(e) => {
                setText(e.target.value);
                setResult(null);
              }}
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
            Available: <strong>{pay ? usd.format(usdBalance) : `${coins.format(baseBalance)} ${base}`}</strong>
          </p>

          {!ready ? (
            <p className={styles.waiting} role="status">
              {stale ? "Paused: no connection. Orders need a live order book." : "Waiting for the order book…"}
            </p>
          ) : estimate && estimate.base > 0 ? (
            <dl className={styles.estimate}>
              <div>
                <dt>{pay ? "You get ≈" : "You receive ≈"}</dt>
                <dd>{pay ? `${coins.format(estimate.base)} ${base}` : usd.format(estimate.quote)}</dd>
              </div>
              <div>
                <dt>{pay ? "You pay ≈" : "You sell"}</dt>
                <dd>{pay ? usd.format(estimate.quote) : `${coins.format(estimate.base)} ${base}`}</dd>
              </div>
              <div>
                <dt>Avg. price</dt>
                <dd>{estimate.avgPrice !== null ? formatPrice(estimate.avgPrice) : "—"}</dd>
              </div>
              <div>
                <dt>Price impact</dt>
                <dd>
                  {estimate.impactBps !== null ? `${fmtBps(estimate.impactBps)} bps` : "—"}
                  <span className={styles.muted}> · {estimate.levelsUsed} level{estimate.levelsUsed === 1 ? "" : "s"}</span>
                </dd>
              </div>
            </dl>
          ) : null}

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
            Review {pay ? "buy" : "sell"}
          </button>
        </>
      ) : (
        estimate && (
          <div className={styles.review}>
            <p className={styles.reviewTitle}>
              Market {side} · {coins.format(estimate.base)} {base}
            </p>
            <dl className={styles.estimate}>
              <div>
                <dt>Avg. price ≈</dt>
                <dd>{estimate.avgPrice !== null ? formatPrice(estimate.avgPrice) : "—"}</dd>
              </div>
              <div>
                <dt>{pay ? "Total cost ≈" : "Total received ≈"}</dt>
                <dd>{usd.format(estimate.quote)}</dd>
              </div>
              <div>
                <dt>Fees</dt>
                <dd>not simulated</dd>
              </div>
            </dl>
            <p className={styles.muted}>
              Play money only. It fills at the order book&apos;s prices at the moment you confirm, which can differ
              slightly from this estimate.
            </p>
            <div className={styles.reviewActions}>
              <button type="button" className={styles.secondary} onClick={() => setStep("edit")}>
                Back
              </button>
              <button type="button" className={pay ? styles.primaryBuy : styles.primarySell} onClick={confirm}>
                Confirm {side}
              </button>
            </div>
          </div>
        )
      )}

      {type === "market" && result && (
        <p className={styles.success} role="status">
          Simulated {result.side === "buy" ? "buy" : "sell"} filled: {coins.format(result.base)} {base} at avg{" "}
          {formatPrice(result.avgPrice)} ({usd.format(result.quote)}).
        </p>
      )}

      <OpenOrders />

      {orders.length > 0 && (
        <div className={styles.history}>
          <div className={styles.historyHead}>
            <span>Recent simulated orders</span>
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                reset();
                setResult(null);
              }}
            >
              Reset account
            </button>
          </div>
          <ul>
            {orders.slice(0, 4).map((o) => (
              <li key={o.id}>
                <span className={o.side === "buy" ? styles.up : styles.down}>{o.side === "buy" ? "BUY" : "SELL"}</span>
                <span>
                  {coins.format(o.base)} {o.productId.split("-")[0]}
                </span>
                <span>@ {formatPrice(o.avgPrice)}</span>
                <time dateTime={new Date(o.at).toISOString()}>{time.format(o.at)}</time>
              </li>
            ))}
          </ul>
          {orders.length > 4 && (
            <a className={styles.link} href="#history">
              All {orders.length} orders
            </a>
          )}
        </div>
      )}

      <p className={styles.footnote}>Play money: starts with $10,000. Saved in this browser only.</p>
    </section>
  );
}
