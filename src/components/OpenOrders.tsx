"use client";

import { formatPrice } from "@/lib/format";
import { useTradeStore } from "@/store/trade-store";
import styles from "./OrderTicket.module.css";

const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });

/** Every waiting limit order, all pairs. Shown even while the ticket is off, so they can be cancelled. */
export function OpenOrders() {
  const orders = useTradeStore((s) => s.openOrders);
  const cancel = useTradeStore((s) => s.cancelLimit);
  if (orders.length === 0) return null;
  return (
    <div className={styles.history}>
      <div className={styles.historyHead}>
        <span>Open limit orders</span>
        <span>{orders.length}</span>
      </div>
      <ul aria-label="Open limit orders">
        {orders.map((o) => {
          const [base] = o.productId.split("-");
          return (
            <li key={o.id}>
              <span className={o.side === "buy" ? styles.up : styles.down}>{o.side === "buy" ? "BUY" : "SELL"}</span>
              <span>
                {coins.format(o.base)} {base}
              </span>
              <span>@ {formatPrice(o.price)}</span>
              <button
                type="button"
                className={styles.link}
                aria-label={`Cancel ${o.side} ${coins.format(o.base)} ${base} at ${formatPrice(o.price)}`}
                onClick={() => cancel(o.id)}
              >
                Cancel
              </button>
            </li>
          );
        })}
      </ul>
      <p className={styles.note}>Fills only while this page is open and connected to Coinbase.</p>
    </div>
  );
}
