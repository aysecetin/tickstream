"use client";

import { type CSSProperties, memo, useLayoutEffect } from "react";
import type { LadderRow } from "@/lib/book/ladder";
import { perf } from "@/lib/perf/runtime";
import { BOOK_LEVELS, type OrderBookState } from "@/hooks/useOrderBook";
import { useTickerStore } from "@/store/ticker-store";
import styles from "./OrderBookPanel.module.css";

const STATUS_TEXT: Record<OrderBookState["status"], string> = {
  off: "Live data only",
  disabled: "Disabled",
  connecting: "Connecting…",
  syncing: "Syncing…",
  ready: "Live",
  reconnecting: "Reconnecting…",
  closed: "Disconnected",
};

/**
 * One ladder slot. Keyed by slot index, not by price: when prices shift, the DOM rows stay put
 * and only their text changes, like a departure board. memo + pre-formatted string props mean
 * a slot whose content didn't change doesn't re-render.
 * The depth bar is a row-wide ::before of the price cell, scaled with transform: scaleX(var(--depth)): a
 * compositor-friendly change, unlike animating width (layout + paint).
 */
const Slot = memo(function Slot({ row, side }: { row: LadderRow | undefined; side: "bid" | "ask" }) {
  if (!row) {
    return (
      <tr className={styles.emptySlot} aria-hidden>
        <td colSpan={3}>&nbsp;</td>
      </tr>
    );
  }
  return (
    <tr
      className={side === "bid" ? styles.bid : styles.ask}
      style={{ "--depth": row.depth } as CSSProperties}
    >
      <td className={styles.price}>{row.priceText}</td>
      <td>{row.sizeText}</td>
      <td>{row.totalText}</td>
    </tr>
  );
});

/** Always BOOK_LEVELS slots per side, so the panel's height never jumps while syncing. */
function slots(rows: readonly LadderRow[], fromEnd: boolean): (LadderRow | undefined)[] {
  const padded: (LadderRow | undefined)[] = Array.from({ length: BOOK_LEVELS }, () => undefined);
  rows.slice(0, BOOK_LEVELS).forEach((row, i) => {
    padded[fromEnd ? BOOK_LEVELS - rows.length + i : i] = row;
  });
  return padded;
}

/**
 * Gets the book from its parent (MarketPanels), which owns the one connection and shares it
 * with the order ticket. memo: typing in the ticket re-renders the parent, not this ladder.
 */
export const OrderBookPanel = memo(function OrderBookPanel({ book }: { book: OrderBookState }) {
  const setSource = useTickerStore((s) => s.setSource);
  const [base, quote] = book.productId.split("-");

  // Counted for the performance panel: this only runs when the visible ladder changed.
  useLayoutEffect(() => {
    perf.recordBookRender();
  });

  const ladder = book.ladder;
  const showLadder = book.status === "ready" && ladder;

  return (
    <section className={styles.panel} aria-labelledby="order-book-title">
      <header className={styles.header}>
        <h2 id="order-book-title" className={styles.title}>
          Order book <span className={styles.pair}>{base}/{quote}</span>
        </h2>
        <span className={styles.status} data-status={book.status} role="status">
          {STATUS_TEXT[book.status]}
          {book.status === "reconnecting" && book.reconnect ? ` · attempt ${book.reconnect.attempt}` : ""}
        </span>
      </header>

      {book.status === "disabled" ? (
        <div className={styles.message}>
          <p>Order book disabled with <code>?book=0</code> (used for with/without measurements).</p>
        </div>
      ) : book.status === "off" ? (
        <div className={styles.message}>
          <p>The order book shows real Coinbase data only, so it&apos;s hidden while prices are simulated.</p>
          <button type="button" className={styles.messageButton} onClick={() => setSource("coinbase")}>
            Switch to Coinbase (live)
          </button>
        </div>
      ) : (
        <table className={styles.table} aria-busy={!showLadder}>
          <thead>
            <tr>
              <th>Price ({quote})</th>
              <th>Size ({base})</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {slots(showLadder ? ladder.asks : [], true).map((row, i) => (
              <Slot key={`a${i}`} row={row} side="ask" />
            ))}
          </tbody>
          <tbody>
            <tr className={styles.spreadRow}>
              <td colSpan={3}>
                {showLadder && ladder.spreadText !== null ? (
                  <>
                    Spread <strong>{ladder.spreadText}</strong>{" "}
                    <span className={styles.muted}>({ladder.spreadBpsText} bps)</span>
                  </>
                ) : (
                  <span className={styles.muted}>
                    {book.status === "syncing" ? "Waiting for a fresh snapshot…" : STATUS_TEXT[book.status]}
                  </span>
                )}
              </td>
            </tr>
          </tbody>
          <tbody>
            {slots(showLadder ? ladder.bids : [], false).map((row, i) => (
              <Slot key={`b${i}`} row={row} side="bid" />
            ))}
          </tbody>
        </table>
      )}

      {book.status === "ready" && (
        <p className={styles.footnote}>
          {book.depth.toLocaleString("en-US")} price levels held · showing top {BOOK_LEVELS} per side
        </p>
      )}
    </section>
  );
});
