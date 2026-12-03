"use client";

import { useLayoutEffect, useRef } from "react";
import { PRODUCT_IDS } from "@/lib/feed/products";
import { formatCompactUsd, formatPct, formatPrice } from "@/lib/format";
import { markDisplayed, perf } from "@/lib/perf/runtime";
import { type TickRow, useTickerStore } from "@/store/ticker-store";
import styles from "./Watchlist.module.css";

function flashClass(row: TickRow): string | undefined {
  if (row.direction === "none") return undefined;
  const even = row.flashSeq % 2 === 0;
  if (row.direction === "up") return even ? styles.flashUpA : styles.flashUpB;
  return even ? styles.flashDownA : styles.flashDownB;
}

function Row({ productId, row }: { productId: string; row: TickRow | undefined }) {
  const [base, quote] = productId.split("-");

  // Measurement point: with no dependency array, runs after every commit of this row.
  // Each render is counted; a latency sample is taken only when a NEW value lands
  // on screen (rows re-rendered with the same value would skew the average).
  const lastShownAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    perf.recordRowRender();
    const receivedAt = row?.receivedAt;
    if (receivedAt !== undefined && receivedAt !== lastShownAt.current) {
      lastShownAt.current = receivedAt;
      markDisplayed(receivedAt);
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
}

/**
 * NAIVE VERSION: the whole table subscribes to `rows`.
 * On every incoming message `rows` becomes a new object, so the table and
 * all 20 rows re-render, even though only one coin changed.
 */
export function Watchlist() {
  const rows = useTickerStore((s) => s.rows);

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
          <Row key={id} productId={id} row={rows[id]} />
        ))}
      </tbody>
    </table>
  );
}
