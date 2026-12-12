"use client";

import { formatPrice } from "@/lib/format";
import { useTradeStore } from "@/store/trade-store";
import { useT } from "@/store/locale-store";
import styles from "./OrderTicket.module.css";

const coins = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });

/** Every waiting limit order, all pairs. Shown even while the ticket is off, so they can be cancelled. */
export function OpenOrders() {
  const t = useT();
  const orders = useTradeStore((s) => s.openOrders);
  const cancel = useTradeStore((s) => s.cancelLimit);
  if (orders.length === 0) return null;
  return (
    <div className={styles.history}>
      <div className={styles.historyHead}>
        <span>{t.limit.open}</span>
        <span>{orders.length}</span>
      </div>
      <ul aria-label={t.limit.open}>
        {orders.map((o) => {
          const [base] = o.productId.split("-");
          return (
            <li key={o.id}>
              <span className={o.side === "buy" ? styles.up : styles.down}>{o.side === "buy" ? t.common.buyTag : t.common.sellTag}</span>
              <span>
                {coins.format(o.base)} {base}
              </span>
              <span>@ {formatPrice(o.price)}</span>
              <button
                type="button"
                className={styles.link}
                aria-label={t.limit.cancel[o.side](`${coins.format(o.base)} ${base}`, formatPrice(o.price))}
                onClick={() => cancel(o.id)}
              >
                {t.common.cancel}
              </button>
            </li>
          );
        })}
      </ul>
      <p className={styles.note}>{t.limit.openNote}</p>
    </div>
  );
}
