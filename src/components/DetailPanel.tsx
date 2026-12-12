"use client";

import { memo, useEffect, useState } from "react";
import { buildLinePath, CHART_RANGES, type ChartRange, DEFAULT_RANGE, type PricePoint } from "@/lib/chart/candles";
import { formatPct, formatPrice } from "@/lib/format";
import { usePriceHistory } from "@/hooks/usePriceHistory";
import { selectStaleSince, useTickerStore } from "@/store/ticker-store";
import { useT } from "@/store/locale-store";
import styles from "./DetailPanel.module.css";

const W = 300;
const H = 96;

/**
 * Hand-rolled SVG line: one <path>, no chart library. Re-renders only when the series changes
 * (new array from mergeLivePrice), not on every tick of other pairs.
 */
const PriceLine = memo(function PriceLine({ points, label }: { points: readonly PricePoint[]; label: string }) {
  const t = useT();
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
        <span>
          {t.chart.low} {formatPrice(line.min)}
        </span>
        <span>
          {t.chart.high} {formatPrice(line.max)}
        </span>
      </figcaption>
    </figure>
  );
});

/** Whole seconds since an epoch-ms time, refreshed every second. Clock read only in the timer (prerender). */
function useSecondsAgo(timeMs: number | undefined): number | null {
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
  return Math.max(0, Math.round((now - timeMs) / 1000));
}

export function DetailPanel() {
  const t = useT();
  const productId = useTickerStore((s) => s.selectedProductId);
  const row = useTickerStore((s) => s.rows[productId]);
  const setSource = useTickerStore((s) => s.setSource);
  const [range, setRange] = useState<ChartRange>(DEFAULT_RANGE);
  const history = usePriceHistory(productId, range);
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  const seconds = useSecondsAgo(row?.exchangeTime);
  const lastTrade = seconds === null ? null : t.chart.ago(seconds);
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
              {formatPct(row.changePct24h)} <span className={styles.muted}>{t.chart.day}</span>
            </span>
          )}
        </div>
      </header>

      {history.status !== "off" && (
        <div className={styles.ranges} role="group" aria-label={t.chart.group}>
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
          <p>{t.chart.offline}</p>
          <button type="button" className={styles.button} onClick={() => setSource("coinbase")}>
            {t.common.switchToLive}
          </button>
        </div>
      ) : history.status === "loading" ? (
        <div className={styles.placeholder} aria-busy="true">
          {t.chart.loading(range)}
        </div>
      ) : history.status === "error" ? (
        <div className={styles.message} role="alert">
          <p>{t.chart.failed(t.chart.reason(history.message))}</p>
          <button type="button" className={styles.button} onClick={history.retry}>
            {t.chart.retry}
          </button>
        </div>
      ) : history.points.length < 2 ? (
        <div className={styles.placeholder}>{t.chart.empty(range)}</div>
      ) : (
        <PriceLine points={history.points} label={t.chart.label(base!, range)} />
      )}

      <p className={styles.footnote}>
        {history.status === "off" ? (
          t.chart.simulatedPrices
        ) : (
          <>
            {stale ? (
              <span className={styles.paused}>{t.chart.paused}</span>
            ) : (
              lastTrade && t.chart.lastTrade(lastTrade)
            )}
            {(stale || lastTrade) && " · "}
            {t.chart.closes(range)}
          </>
        )}
      </p>
    </section>
  );
}
