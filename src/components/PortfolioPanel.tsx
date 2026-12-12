"use client";

import { formatPct, formatPrice, formatSignedUsd, formatUsd } from "@/lib/format";
import { heldCoins, totalEquity, valuePosition } from "@/lib/trade/portfolio";
import { selectStaleSince, useTickerStore } from "@/store/ticker-store";
import { STARTING_USD, useTradeStore } from "@/store/trade-store";
import { useT } from "@/store/locale-store";
import styles from "./PortfolioPanel.module.css";

type TickerSnapshot = ReturnType<typeof useTickerStore.getState>;

const coinFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });

/** Real (Coinbase) price only. Holdings are never valued at simulator prices. */
const realPrice = (s: TickerSnapshot, coin: string): number | null =>
  s.source === "coinbase" ? (s.rows[`${coin}-USD`]?.price ?? null) : null;

const tone = (n: number | null) => (n === null || Math.abs(n) < 0.005 ? undefined : n > 0 ? styles.up : styles.down);

/** Subscribes to its own pair's price only, like a watchlist row. */
function PositionRow({ coin }: { coin: string }) {
  const t = useT();
  const qty = useTradeStore((s) => s.balances[coin] ?? 0);
  const cost = useTradeStore((s) => s.costBasis[coin] ?? null);
  const price = useTickerStore((s) => realPrice(s, coin));
  const { avgCost, value, pnl, pnlPct } = valuePosition(qty, cost, price);

  return (
    <li className={styles.position}>
      <div className={styles.coin}>
        <strong>{coin}</strong>
        <span>{coinFormat.format(qty)}</span>
      </div>
      <dl className={styles.fields}>
        <div>
          <dt>{t.portfolio.avgCost}</dt>
          <dd>{avgCost !== null ? formatPrice(avgCost) : t.portfolio.unknown}</dd>
        </div>
        <div>
          <dt>{t.portfolio.price}</dt>
          <dd className={styles.live}>{price !== null ? formatPrice(price) : "—"}</dd>
        </div>
        <div>
          <dt>{t.portfolio.value}</dt>
          <dd className={styles.live}>{value !== null ? formatUsd(value) : "—"}</dd>
        </div>
        <div>
          <dt>{t.portfolio.unrealized}</dt>
          <dd className={`${styles.live} ${tone(pnl) ?? ""}`}>
            {pnl !== null && pnlPct !== null ? `${formatSignedUsd(pnl)} (${formatPct(pnlPct)})` : "—"}
          </dd>
        </div>
      </dl>
    </li>
  );
}

/**
 * Total value, return and cash, shown above the watchlist. Re-renders only when the total
 * itself changes.
 */
export function PortfolioSummary() {
  const t = useT();
  const balances = useTradeStore((s) => s.balances);
  const equity = useTickerStore((s) => totalEquity(balances, (coin) => realPrice(s, coin)));
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  const change = equity === null ? null : equity - STARTING_USD;

  return (
    <section className={styles.overview} aria-label={t.portfolio.summaryRegion} data-stale={stale}>
      <dl className={styles.summary}>
        <div>
          <dt>{t.portfolio.totalValue}</dt>
          <dd className={styles.live}>{equity !== null ? formatUsd(equity) : "—"}</dd>
        </div>
        <div>
          <dt>{t.portfolio.totalReturn}</dt>
          <dd className={`${styles.live} ${tone(change) ?? ""}`}>
            {change !== null ? `${formatSignedUsd(change)} (${formatPct((change / STARTING_USD) * 100)})` : "—"}
          </dd>
        </div>
        <div>
          <dt>{t.portfolio.cash}</dt>
          <dd>{formatUsd(balances.USD ?? 0)}</dd>
        </div>
      </dl>
      <a className={styles.more} href="#portfolio">
        {t.portfolio.more}
      </a>
    </section>
  );
}

/**
 * Holdings of the play-money account, valued at live prices. The account itself is loaded by
 * the order ticket after mount (rehydrateTradeStore).
 */
export function PortfolioPanel() {
  const t = useT();
  const balances = useTradeStore((s) => s.balances);
  const costBasis = useTradeStore((s) => s.costBasis);
  const realized = useTradeStore((s) => s.realizedPnl);
  const incomplete = useTradeStore((s) => s.realizedIncomplete);
  const simulator = useTickerStore((s) => s.source === "simulator");
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  const coins = heldCoins(balances);
  const unknownCost = coins.some((c) => (costBasis[c] ?? null) === null);

  return (
    <section id="portfolio" className={styles.panel} aria-label={t.portfolio.region} data-stale={stale}>
      <header className={styles.header}>
        <h2 className={styles.title}>{t.portfolio.title}</h2>
        <span className={styles.simTag}>{t.common.simulated}</span>
      </header>

      {coins.length > 0 && simulator && (
        <p className={styles.warning} role="status">
          {t.portfolio.noLivePrice}
        </p>
      )}
      {coins.length > 0 && stale && (
        <p className={styles.warning} role="status">
          {t.portfolio.stale}
        </p>
      )}

      <p className={styles.realized}>
        {t.portfolio.realized}
        {incomplete ? " *" : ""} <strong className={tone(realized)}>{formatSignedUsd(realized)}</strong>
      </p>

      {coins.length === 0 ? (
        <p className={styles.empty}>{t.portfolio.empty}</p>
      ) : (
        <ul className={styles.list}>
          {coins.map((coin) => (
            <PositionRow key={coin} coin={coin} />
          ))}
        </ul>
      )}

      <p className={styles.footnote}>
        {t.portfolio.footnote}
        {unknownCost && ` ${t.portfolio.unknownNote}`}
        {incomplete && ` ${t.portfolio.incompleteNote}`}
      </p>
    </section>
  );
}
