"use client";

import { useState } from "react";
import { formatPrice, formatSignedUsd, formatUsd } from "@/lib/format";
import { csvFileName, type HistoryOrder, ordersToCsv, pairsIn } from "@/lib/trade/history";
import { MAX_ORDERS, useTradeStore } from "@/store/trade-store";
import styles from "./TradeHistoryPanel.module.css";

/** Rows shown before "Show all": the newest ones are what people look for. */
const PAGE = 25;
const ALL = "all";

const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
// Fixed locale like the rest of the app; the browser's own time zone (the user's).
const when = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Starts a download of the file in the browser. Nothing is uploaded. */
function download(text: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  // Revoked on the next task: some browsers start reading the URL after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function RealizedCell({ order }: { order: HistoryOrder }) {
  if (order.side === "buy") return <td className={styles.muted}>—</td>;
  const r = order.realized;
  if (r === undefined || r === null) return <td className={styles.muted}>unknown</td>;
  const tone = Math.abs(r) < 0.005 ? "" : r > 0 ? styles.up : styles.down;
  return <td className={tone}>{formatSignedUsd(r)}</td>;
}

/**
 * Every simulated order with its realized profit/loss, filterable by pair and exportable as
 * CSV. Reads the same saved account as the ticket; the file is built in the browser.
 */
export function TradeHistoryPanel() {
  const orders = useTradeStore((s) => s.orders);
  const [pair, setPair] = useState(ALL);
  const [showAll, setShowAll] = useState(false);

  const pairs = pairsIn(orders);
  // A pair can disappear (account reset): fall back to all instead of an empty filtered list.
  const activePair = pair !== ALL && pairs.includes(pair) ? pair : ALL;
  const filtered = activePair === ALL ? orders : orders.filter((o) => o.productId === activePair);
  const shown = showAll ? filtered : filtered.slice(0, PAGE);
  const realized = filtered.reduce((sum, o) => sum + (o.side === "sell" ? (o.realized ?? 0) : 0), 0);
  const unknown = filtered.some((o) => o.side === "sell" && (o.realized ?? null) === null);

  return (
    <section id="history" className={styles.panel} aria-label="Trade history">
      <header className={styles.header}>
        <h2 className={styles.title}>Trade history</h2>
        <span className={styles.simTag}>Simulated</span>
      </header>

      {orders.length === 0 ? (
        <p className={styles.muted}>No orders yet. Every simulated buy and sell is listed here.</p>
      ) : (
        <>
          <div className={styles.controls}>
            {pairs.length > 1 && (
              <label className={styles.filter}>
                <span>Pair</span>
                <select
                  aria-label="Filter by pair"
                  value={activePair}
                  onChange={(e) => {
                    setPair(e.target.value);
                    setShowAll(false);
                  }}
                >
                  <option value={ALL}>All pairs</option>
                  {pairs.map((p) => (
                    <option key={p} value={p}>
                      {p.replace("-", "/")}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p className={styles.count}>
              {filtered.length} {filtered.length === 1 ? "order" : "orders"} · realized{" "}
              <span className={realized > 0.005 ? styles.up : realized < -0.005 ? styles.down : ""}>
                {formatSignedUsd(realized)}
                {unknown ? " *" : ""}
              </span>
            </p>
            <button
              type="button"
              className={styles.export}
              onClick={() =>
                download(ordersToCsv(filtered), csvFileName(new Date(), activePair === ALL ? undefined : activePair))
              }
            >
              Export CSV
            </button>
          </div>

          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Pair</th>
                  <th scope="col">Side</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Avg. price</th>
                  <th scope="col">Total</th>
                  <th scope="col">Realized P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((o) => (
                  <tr key={o.id}>
                    <td className={styles.muted}>
                      <time dateTime={new Date(o.at).toISOString()}>{when.format(o.at)}</time>
                    </td>
                    <td>{o.productId.replace("-", "/")}</td>
                    <td className={o.side === "buy" ? styles.up : styles.down}>{o.side === "buy" ? "Buy" : "Sell"}
                      {o.type === "limit" && <span className={styles.muted}> · limit</span>}
                    </td>
                    <td>
                      {coins.format(o.base)} {o.productId.split("-")[0]}
                    </td>
                    <td>{formatPrice(o.avgPrice)}</td>
                    <td>{formatUsd(o.quote)}</td>
                    <RealizedCell order={o} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {filtered.length > PAGE && (
            <button type="button" className={styles.more} onClick={() => setShowAll((v) => !v)}>
              {showAll ? `Show latest ${PAGE}` : `Show all ${filtered.length}`}
            </button>
          )}
        </>
      )}

      <p className={styles.footnote}>
        Times in your time zone; the CSV uses UTC. Keeps the latest {MAX_ORDERS} orders, saved in this browser only.
        {unknown && " * Excludes sales whose cost is unknown."}
      </p>
    </section>
  );
}
