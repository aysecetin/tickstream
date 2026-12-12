"use client";

import { memo, useEffect, useState } from "react";
import { buildLinePath, CHART_RANGES, type ChartRange, DEFAULT_RANGE, type PricePoint } from "@/lib/chart/candles";
import { formatPct, formatPrice } from "@/lib/format";
import { usePriceHistory } from "@/hooks/usePriceHistory";
import { selectStaleSince, useTickerStore } from "@/store/ticker-store";
import styles from "./DetailPanel.module.css";

const W = 300;
const H = 96;

/**
 * Hand-rolled SVG line: one <path>, no chart library. Re-renders only when the series changes
 * (new array from mergeLivePrice), not on every tick of other pairs.
 */
const PriceLine = memo(function PriceLine({ points, label }: { points: readonly PricePoint[]; label: string }) {
  const line = buildLinePath(points, W, H, 4);
  const up = (points.at(-1)?.close ?? 0) >= (points[0]?.close ?? 0);
  return (
    <figure className={styles.chart}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className={styles.svg}
        data-trend={up ? "up" : "down"}
        role="img"
        aria-label={label}
      >
        <path d={line.d} className={styles.line} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className={styles.range}>
        <span>Low {formatPrice(line.min)}</span>
        <span>High {formatPrice(line.max)}</span>
      </figcaption>
    </figure>
  );
});

/** "12s ago" from an epoch-ms time, refreshed every second. Clock read only in the timer (prerender). */
function useAgo(timeMs: number | undefined): string | null {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (timeMs === undefined) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [timeMs]);
  if (timeMs === undefined || now === 0) return null;
  const s = Math.max(0, Math.round((now - timeMs) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
}

export function DetailPanel() {
  const productId = useTickerStore((s) => s.selectedProductId);
  const row = useTickerStore((s) => s.rows[productId]);
  const setSource = useTickerStore((s) => s.setSource);
  const [range, setRange] = useState<ChartRange>(DEFAULT_RANGE);
  const history = usePriceHistory(productId, range);
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  const lastTrade = useAgo(row?.exchangeTime);
  const [base, quote] = productId.split("-");

  return (
    <section className={styles.panel} aria-labelledby="detail-title">
      <header className={styles.header}>
        <h2 id="detail-title" className={styles.title}>
          {base}
          <span className={styles.pair}>/{quote}</span>
        </h2>
        <div className={styles.quote} data-stale={stale || undefined}>
          <span className={styles.price}>{row ? formatPrice(row.price) : "—"}</span>
          {row && (
            <span className={styles.change} data-dir={row.changePct24h >= 0 ? "up" : "down"}>
              {formatPct(row.changePct24h)} <span className={styles.muted}>24h</span>
            </span>
          )}
        </div>
      </header>

      {history.status !== "off" && (
        <div className={styles.ranges} role="group" aria-label="Chart range">
          {CHART_RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              className={styles.rangeButton}
              aria-pressed={r.id === range.id}
              onClick={() => setRange(r)}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}

      {history.status === "off" ? (
        <div className={styles.message}>
          <p>Price history is real Coinbase data, so it&apos;s hidden while prices are simulated.</p>
          <button type="button" className={styles.button} onClick={() => setSource("coinbase")}>
            Switch to Coinbase (live)
          </button>
        </div>
      ) : history.status === "loading" ? (
        <div className={styles.placeholder} aria-busy="true">
          Loading {range.label} history…
        </div>
      ) : history.status === "error" ? (
        <div className={styles.message} role="alert">
          <p>Couldn&apos;t load price history ({history.message}).</p>
          <button type="button" className={styles.button} onClick={history.retry}>
            Try again
          </button>
        </div>
      ) : history.points.length < 2 ? (
        <div className={styles.placeholder}>No trades in the last {range.span}.</div>
      ) : (
        <PriceLine points={history.points} label={`${base} price over the last ${range.span}`} />
      )}

      <p className={styles.footnote}>
        {history.status === "off" ? (
          "Simulated prices"
        ) : (
          <>
            {stale ? (
              <span className={styles.paused}>Paused (no connection)</span>
            ) : (
              lastTrade && <>Last trade {lastTrade}</>
            )}
            {(stale || lastTrade) && " · "}{range.candle} closes from Coinbase REST
          </>
        )}
      </p>
    </section>
  );
}
