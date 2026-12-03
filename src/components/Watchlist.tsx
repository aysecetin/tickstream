"use client";

import { memo, useLayoutEffect, useRef } from "react";
import { PRODUCT_IDS } from "@/lib/feed/products";
import { formatCompactUsd, formatPct, formatPrice } from "@/lib/format";
import { markDisplayed, perf } from "@/lib/perf/runtime";
import { type TickRow, useTickerStore } from "@/store/ticker-store";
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
    <tr className={row ? flashClass(row) : undefined}>
      <td>
        <span className={styles.symbol}>{base}</span>
        <span className={styles.quote}>/{quote}</span>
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
 * The table itself subscribes to nothing: it renders once and never again.
 * Updates reach the rows directly.
 */
export function Watchlist() {
  return (
    <table className={styles.table}>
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
