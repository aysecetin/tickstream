"use client";

import { type KeyboardEvent, memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import { PRODUCT_IDS } from "@/lib/feed/products";
import { formatCompactUsd, formatPct, formatPrice } from "@/lib/format";
import { isNavKey, nextItem } from "@/lib/list-nav";
import { markDisplayed, perf } from "@/lib/perf/runtime";
import { orderPairs, type SortKey } from "@/lib/watchlist/sort";
import { selectStaleSince, type TickRow, useTickerStore } from "@/store/ticker-store";
import { rehydrateWatchlistStore, useWatchlistStore } from "@/store/watchlist-store";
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
  const starred = useWatchlistStore((s) => s.favorites.includes(productId));
  const toggleFavorite = useWatchlistStore((s) => s.toggleFavorite);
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
          className={styles.star}
          aria-label={`Favorite ${base}`}
          aria-pressed={starred}
          onClick={(e) => {
            e.stopPropagation(); // starring a pair doesn't select it
            toggleFavorite(productId);
          }}
        >
          {starred ? "★" : "☆"}
        </button>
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
  event.preventDefault(); // don't scroll the page
  // The order on screen (sorted, favorites first) is what ↑/↓ must follow.
  const buttons = Array.from(
    event.currentTarget.closest("tbody")?.querySelectorAll<HTMLButtonElement>("button[data-product-id]") ?? [],
  );
  const target = nextItem(buttons, event.currentTarget, event.key);
  if (!target?.dataset.productId) return;
  useTickerStore.getState().selectProduct(target.dataset.productId);
  target.focus();
}

/** How often a sorted table re-orders. Every frame would make rows jump faster than anyone can read. */
const RESORT_MS = 1_000;

/**
 * Display order. A new sort or favorite applies at once; price moves re-order at most once a
 * second, and not while the mouse is over the rows (a row must not slide away under a click).
 */
function useRowOrder(paused: { current: boolean }): readonly string[] {
  const favorites = useWatchlistStore((s) => s.favorites);
  const sort = useWatchlistStore((s) => s.sort);
  const [version, resort] = useReducer((v: number) => v + 1, 0);

  // Moving a row in the DOM can drop keyboard focus. Remember what had it just before a
  // re-order (never earlier: focus the user moved away must not be pulled back), then restore.
  const focused = useRef<Element | null>(null);
  const remember = useCallback(() => {
    focused.current = document.activeElement;
  }, []);

  useEffect(() => {
    // Store listeners run before React re-renders, so this sees the focus before rows move.
    const unsubscribe = useWatchlistStore.subscribe(remember);
    rehydrateWatchlistStore();
    return unsubscribe;
  }, [remember]);

  // Only price, change and volume move with the market; names don't.
  const live = sort !== null && sort.key !== "pair";
  useEffect(() => {
    if (!live) return;
    const tick = () => {
      if (paused.current) return;
      remember();
      resort();
    };
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, RESORT_MS);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [live, sort, paused, remember]);

  const order = useMemo(
    () => orderPairs(PRODUCT_IDS, useTickerStore.getState().rows, favorites, sort),
    // `version` is the clock: prices are read from the store only when it (or the choice) changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [favorites, sort, version],
  );

  useLayoutEffect(() => {
    const el = focused.current;
    focused.current = null;
    if (el instanceof HTMLElement && el.isConnected && document.activeElement === document.body) {
      el.focus({ preventScroll: true });
    }
  }, [order]);

  return order;
}

const COLUMNS: readonly { key: SortKey; title: string }[] = [
  { key: "pair", title: "Pair" },
  { key: "price", title: "Price" },
  { key: "change", title: "24h %" },
  { key: "volume", title: "24h Volume" },
];

function SortHeader({ column, title }: { column: SortKey; title: string }) {
  const dir = useWatchlistStore((s) => (s.sort?.key === column ? s.sort.dir : null));
  const cycleSort = useWatchlistStore((s) => s.cycleSort);
  return (
    <th aria-sort={dir === null ? undefined : dir === "asc" ? "ascending" : "descending"}>
      <button type="button" className={styles.sortButton} onClick={() => cycleSort(column)}>
        {title}
        <span className={styles.arrow} aria-hidden="true">
          {dir === null ? "" : dir === "asc" ? "▲" : "▼"}
        </span>
      </button>
    </th>
  );
}

/**
 * The table subscribes to one boolean (stale or not) plus the order: it re-renders when the
 * connection is lost or comes back and when rows are re-ordered, and the memoized rows don't
 * re-render with it. Prices reach the rows directly.
 */
export function Watchlist() {
  const stale = useTickerStore((s) => selectStaleSince(s) !== null);
  const hovered = useRef(false);
  const order = useRowOrder(hovered);

  return (
    <table className={styles.table} data-stale={stale || undefined}>
      <thead>
        <tr>
          {COLUMNS.map((c) => (
            <SortHeader key={c.key} column={c.key} title={c.title} />
          ))}
        </tr>
      </thead>
      <tbody
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") hovered.current = true;
        }}
        onPointerLeave={() => {
          hovered.current = false;
        }}
      >
        {order.map((id) => (
          <Row key={id} productId={id} />
        ))}
      </tbody>
    </table>
  );
}
