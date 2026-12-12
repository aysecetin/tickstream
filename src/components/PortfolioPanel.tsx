"use client";

import { formatPct, formatPrice, formatSignedUsd, formatUsd } from "@/lib/format";
import { heldCoins, totalEquity, valuePosition } from "@/lib/trade/portfolio";
import { selectStaleSince, useTickerStore } from "@/store/ticker-store";
import { STARTING_USD, useTradeStore } from "@/store/trade-store";
import styles from "./PortfolioPanel.module.css";

type TickerSnapshot = ReturnType<typeof useTickerStore.getState>;

const coinFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });

/** Real (Coinbase) price only. Holdings are never valued at simulator prices. */
const realPrice = (s: TickerSnapshot, coin: string): number | null =>
  s.source === "coinbase" ? (s.rows[`${coin}-USD`]?.price ?? null) : null;

const tone = (n: number | null) => (n === null || Math.abs(n) < 0.005 ? undefined : n > 0 ? styles.up : styles.down);

/** Subscribes to its own pair's price only, like a watchlist row. */
function PositionRow({ coin }: { coin: string }) {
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
          <dt>Avg. cost</dt>
          <dd>{avgCost !== null ? formatPrice(avgCost) : "unknown"}</dd>
        </div>
        <div>
          <dt>Price</dt>
          <dd className={styles.live}>{price !== null ? formatPrice(price) : "—"}</dd>
        </div>
        <div>
          <dt>Value</dt>
          <dd className={styles.live}>{value !== null ? formatUsd(value) : "—"}</dd>
        </div>
        <div>
          <dt>Unrealized P&amp;L</dt>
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
  const balances = useTradeStore((s) => s.balances);
  const equity = useTickerStore((s) => totalEquity(balances, (coin) => realPrice(s, coin)));
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  const change = equity === null ? null : equity - STARTING_USD;

  return (
    <section className={styles.overview} aria-label="Portfolio summary" data-stale={stale}>
      <dl className={styles.summary}>
        <div>
          <dt>Total value</dt>
          <dd className={styles.live}>{equity !== null ? formatUsd(equity) : "—"}</dd>
        </div>
        <div>
          <dt>Total return</dt>
          <dd className={`${styles.live} ${tone(change) ?? ""}`}>
            {change !== null ? `${formatSignedUsd(change)} (${formatPct((change / STARTING_USD) * 100)})` : "—"}
          </dd>
        </div>
        <div>
          <dt>Cash</dt>
          <dd>{formatUsd(balances.USD ?? 0)}</dd>
        </div>
      </dl>
      <a className={styles.more} href="#portfolio">
        Simulated portfolio ↓
      </a>
    </section>
  );
}

/**
 * Holdings of the play-money account, valued at live prices. The account itself is loaded by
 * the order ticket after mount (rehydrateTradeStore).
 */
export function PortfolioPanel() {
  const balances = useTradeStore((s) => s.balances);
  const costBasis = useTradeStore((s) => s.costBasis);
  const realized = useTradeStore((s) => s.realizedPnl);
  const incomplete = useTradeStore((s) => s.realizedIncomplete);
  const simulator = useTickerStore((s) => s.source === "simulator");
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  const coins = heldCoins(balances);
  const unknownCost = coins.some((c) => (costBasis[c] ?? null) === null);

  return (
    <section id="portfolio" className={styles.panel} aria-label="Simulated portfolio" data-stale={stale}>
      <header className={styles.header}>
        <h2 className={styles.title}>Portfolio</h2>
        <span className={styles.simTag}>Simulated</span>
      </header>

      {coins.length > 0 && simulator && (
        <p className={styles.warning} role="status">
          Live price unavailable: holdings aren&apos;t valued at simulator prices. Switch to Coinbase to see their value.
        </p>
      )}
      {coins.length > 0 && stale && (
        <p className={styles.warning} role="status">
          Not live: values use the last known prices until the connection is back.
        </p>
      )}

      <p className={styles.realized}>
        Realized P&amp;L{incomplete ? " *" : ""} <strong className={tone(realized)}>{formatSignedUsd(realized)}</strong>
      </p>

      {coins.length === 0 ? (
        <p className={styles.empty}>No holdings yet. Coins you buy in the Trade panel appear here.</p>
      ) : (
        <ul className={styles.list}>
          {coins.map((coin) => (
            <PositionRow key={coin} coin={coin} />
          ))}
        </ul>
      )}

      <p className={styles.footnote}>
        Play money. Average-cost method, fees not simulated.
        {unknownCost && " “Unknown” cost: bought before cost tracking was added."}
        {incomplete && " * Excludes sales whose cost is unknown."}
      </p>
    </section>
  );
}
