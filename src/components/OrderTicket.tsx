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
import { useT } from "@/store/locale-store";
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
  const t = useT();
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
    if (amount === null) error = t.problems.order.notNumber;
    else if (amount <= 0) error = t.problems.order.notPositive;
    else if (estimate) error = validateOrder({ side, amount, estimate, usdBalance, baseBalance, baseSymbol: base }, t.problems.order);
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
        {t.trade.title} <span className={styles.pair}>{base}/{quote}</span>
      </h2>
      <span className={styles.simTag}>{t.common.simulated}</span>
    </header>
  );

  if (book.status === "off" || book.status === "disabled") {
    return (
      <section id="trade" className={styles.panel} aria-label={t.trade.region}>
        {header}
        <div className={styles.message}>
          <p>{book.status === "off" ? t.trade.offSimulated : t.trade.offDisabled}</p>
          {book.status === "off" && (
            <button type="button" className={styles.secondary} onClick={() => setSource("coinbase")}>
              {t.common.switchToLive}
            </button>
          )}
        </div>
        <OpenOrders />
      </section>
    );
  }

  const pay = side === "buy";
  return (
    <section id="trade" className={styles.panel} aria-label={t.trade.region}>
      {header}

      <div className={styles.sides} role="group" aria-label={t.trade.side}>
        <button type="button" className={styles.buy} aria-pressed={side === "buy"} onClick={() => chooseSide("buy")}>
          {t.common.buy}
        </button>
        <button type="button" className={styles.sell} aria-pressed={side === "sell"} onClick={() => chooseSide("sell")}>
          {t.common.sell}
        </button>
      </div>

      <div className={styles.types} role="group" aria-label={t.trade.type}>
        <button type="button" aria-pressed={type === "market"} onClick={() => setType("market")}>
          {t.trade.market}
        </button>
        <button type="button" aria-pressed={type === "limit"} onClick={() => setType("limit")}>
          {t.trade.limit}
        </button>
      </div>

      {type === "limit" ? (
        <LimitForm key={`${book.productId}-${side}`} productId={book.productId} side={side} />
      ) : step === "edit" ? (
        <>
          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label htmlFor={inputId}>
                {pay ? (unit === "quote" ? t.common.spend : t.common.buy) : t.common.sell} ({unit === "quote" ? quote : base})
              </label>
              <button
                type="button"
                className={styles.link}
                onClick={() => {
                  setUnit(unit === "quote" ? "base" : "quote");
                  setText("");
                }}
              >
                {t.common.enterIn(unit === "quote" ? base : quote)}
              </button>
            </div>
            <input
              id={inputId}
              className={styles.input}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder={t.common.amountExample(unit === "quote" ? "250" : "0.01")}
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
                  {f === 1 ? t.common.max : `${f * 100}%`}
                </button>
              ))}
            </div>
          </div>

          <p className={styles.available}>
            {t.common.available} <strong>{pay ? usd.format(usdBalance) : `${coins.format(baseBalance)} ${base}`}</strong>
          </p>

          {!ready ? (
            <p className={styles.waiting} role="status">
              {stale ? t.trade.paused : t.trade.waitingBook}
            </p>
          ) : estimate && estimate.base > 0 ? (
            <dl className={styles.estimate}>
              <div>
                <dt>{pay ? t.trade.youGet : t.trade.youReceive}</dt>
                <dd>{pay ? `${coins.format(estimate.base)} ${base}` : usd.format(estimate.quote)}</dd>
              </div>
              <div>
                <dt>{pay ? t.trade.youPay : t.trade.youSell}</dt>
                <dd>{pay ? usd.format(estimate.quote) : `${coins.format(estimate.base)} ${base}`}</dd>
              </div>
              <div>
                <dt>{t.trade.avgPrice}</dt>
                <dd>{estimate.avgPrice !== null ? formatPrice(estimate.avgPrice) : "—"}</dd>
              </div>
              <div>
                <dt>{t.trade.impact}</dt>
                <dd>
                  {estimate.impactBps !== null ? `${fmtBps(estimate.impactBps)} bps` : "—"}
                  <span className={styles.muted}> · {t.trade.levels(estimate.levelsUsed)}</span>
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
            {t.trade.review[side]}
          </button>
        </>
      ) : (
        estimate && (
          <div className={styles.review}>
            <p className={styles.reviewTitle}>
              {t.trade.marketTitle[side]} · {coins.format(estimate.base)} {base}
            </p>
            <dl className={styles.estimate}>
              <div>
                <dt>{t.trade.avgPrice} ≈</dt>
                <dd>{estimate.avgPrice !== null ? formatPrice(estimate.avgPrice) : "—"}</dd>
              </div>
              <div>
                <dt>{pay ? t.trade.totalCostAbout : t.trade.totalReceivedAbout}</dt>
                <dd>{usd.format(estimate.quote)}</dd>
              </div>
              <div>
                <dt>{t.trade.fees}</dt>
                <dd>{t.trade.noFees}</dd>
              </div>
            </dl>
            <p className={styles.muted}>
              {t.trade.reviewNote}
            </p>
            <div className={styles.reviewActions}>
              <button type="button" className={styles.secondary} onClick={() => setStep("edit")}>
                {t.common.back}
              </button>
              <button type="button" className={pay ? styles.primaryBuy : styles.primarySell} onClick={confirm}>
                {t.trade.confirm[side]}
              </button>
            </div>
          </div>
        )
      )}

      {type === "market" && result && (
        <p className={styles.success} role="status">
          {t.trade.filled[result.side](
            `${coins.format(result.base)} ${base}`,
            formatPrice(result.avgPrice),
            usd.format(result.quote),
          )}
        </p>
      )}

      <OpenOrders />

      {orders.length > 0 && (
        <div className={styles.history}>
          <div className={styles.historyHead}>
            <span>{t.trade.recent}</span>
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                reset();
                setResult(null);
              }}
            >
              {t.trade.reset}
            </button>
          </div>
          <ul>
            {orders.slice(0, 4).map((o) => (
              <li key={o.id}>
                <span className={o.side === "buy" ? styles.up : styles.down}>{o.side === "buy" ? t.common.buyTag : t.common.sellTag}</span>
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
              {t.trade.all(orders.length)}
            </a>
          )}
        </div>
      )}

      <p className={styles.footnote}>{t.trade.footnote}</p>
    </section>
  );
}
