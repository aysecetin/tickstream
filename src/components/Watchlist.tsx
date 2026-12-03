"use client";

import { type KeyboardEvent, memo, useLayoutEffect, useRef } from "react";
import { PRODUCT_IDS } from "@/lib/feed/products";
import { formatCompactUsd, formatPct, formatPrice } from "@/lib/format";
import { isNavKey, nextItem } from "@/lib/list-nav";
import { markDisplayed, perf } from "@/lib/perf/runtime";
import { selectStaleSince, type TickRow, useTickerStore } from "@/store/ticker-store";
import styles from "./Watchlist.module.css";

/**
 * The class goes on the <tr>, but nothing on the row itself animates: the CSS uses it to show
 * one opacity-only overlay (::after) across the row. a/b alternates by flashSeq parity so the
 * animation restarts on every price change (see Watchlist.module.css).
 */
function flashClass(row: TickRow): string | undefined {
  if (row.direction === "none") return undefined;
  const even = row.flashSeq % 2 === 0;
  if (row.direction === "up") return even ? styles.flashUpA : styles.flashUpB;
  return even ? styles.flashDownA : styles.flashDownB;
}

/**
 * Each row subscribes ONLY to its own coin. After a batched update, unchanged rows
 * keep the same object reference, so the selector returns the same value and
 * Zustand skips that row's render.
 * memo: the parent (Watchlist) re-rendering doesn't re-render rows (props are just productId).
 */
const Row = memo(function Row({ productId }: { productId: string }) {
  const row: TickRow | undefined = useTickerStore((s) => s.rows[productId]);
  // A boolean selector: when the selection moves from BTC to ETH, only those two rows
  // see their answer change, so only those two re-render.
  const selected = useTickerStore((s) => s.selectedProductId === productId);
  const selectProduct = useTickerStore((s) => s.selectProduct);
  const [base, quote] = productId.split("-");

  // Measurement point: with no dependency array, runs after every commit of this row.
  // Each render is counted; a latency sample is taken only when a NEW value lands
  // on screen (rows re-rendered with the same value would skew the average).
  // "New" is decided by object identity: applyTick creates a new object on every update.
  // (receivedAt alone isn't enough: the simulator stamps all messages from one pump with the same time.)
  const lastShown = useRef<TickRow | undefined>(undefined);
  useLayoutEffect(() => {
    perf.recordRowRender();
    if (row && row !== lastShown.current) {
      lastShown.current = row;
      markDisplayed(row.receivedAt);
    }
  });

  return (
    // Row click is a mouse convenience; keyboard users get the real <button> below.
    <tr
      className={[row ? flashClass(row) : undefined, selected ? styles.selected : undefined]
        .filter(Boolean)
        .join(" ")}
      onClick={() => selectProduct(productId)}
    >
      <td>
        <button
          type="button"
          className={styles.pairButton}
          data-product-id={productId}
          aria-current={selected ? "true" : undefined}
          onKeyDown={onNavKey}
        >
          <span className={styles.symbol}>{base}</span>
          <span className={styles.quote}>/{quote}</span>
        </button>
      </td>
      {row ? (
        <>
          <td>{formatPrice(row.price)}</td>
          <td className={row.changePct24h >= 0 ? styles.up : styles.down}>
            {formatPct(row.changePct24h)}
          </td>
          {/* Coinbase volume is in base units (BTC); converted to USD for comparability */}
          <td>{formatCompactUsd(row.volume24h * row.price)}</td>
        </>
      ) : (
        <td className={styles.empty} colSpan={3}>
          waiting…
        </td>
      )}
    </tr>
  );
});

/**
 * ↑/↓/Home/End on a pair button: select the target pair and move focus to its button,
 * like a list in a trading app. Which pair is next is decided by the pure `nextItem`.
 */
function onNavKey(event: KeyboardEvent<HTMLButtonElement>): void {
  if (!isNavKey(event.key)) return;
  const current = event.currentTarget.dataset.productId;
  if (!current) return;
  event.preventDefault(); // don't scroll the page
  const target = nextItem(PRODUCT_IDS as readonly string[], current, event.key);
  if (!target) return;
  useTickerStore.getState().selectProduct(target);
  event.currentTarget
    .closest("tbody")
    ?.querySelector<HTMLButtonElement>(`button[data-product-id="${target}"]`)
    ?.focus();
}

/**
 * The table subscribes to one boolean (stale or not): it re-renders only when the connection
 * is lost or comes back, and the memoized rows don't re-render with it. Prices reach the rows directly.
 */
export function Watchlist() {
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  return (
    <table className={styles.table} data-stale={stale || undefined}>
      <thead>
        <tr>
          <th>Pair</th>
          <th>Price</th>
          <th>24h %</th>
          <th>24h Volume</th>
        </tr>
      </thead>
      <tbody>
        {PRODUCT_IDS.map((id) => (
          <Row key={id} productId={id} />
        ))}
      </tbody>
    </table>
  );
}
