/**
 * Watchlist ordering: favorites pinned on top, then the chosen column. Pure functions.
 */
export const SORT_KEYS = ["pair", "price", "change", "volume"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = "asc" | "desc";
/** null = the default order (PRODUCT_IDS). */
export type Sort = { key: SortKey; dir: SortDir } | null;

export interface SortableRow {
  price: number;
  changePct24h: number;
  volume24h: number;
}

/** Names start A→Z, numbers start biggest first; the third click goes back to the default. */
export function nextSort(current: Sort, key: SortKey): Sort {
  const first: SortDir = key === "pair" ? "asc" : "desc";
  if (current?.key !== key) return { key, dir: first };
  if (current.dir === first) return { key, dir: first === "asc" ? "desc" : "asc" };
  return null;
}

function valueOf(key: Exclude<SortKey, "pair">, row: SortableRow): number {
  if (key === "price") return row.price;
  if (key === "change") return row.changePct24h;
  return row.volume24h * row.price; // USD volume, the number the column shows
}

/**
 * The pairs in display order. Favorites come first; the sort applies inside each group.
 * Pairs without data yet go to the end of their group in either direction, and ties keep
 * the default order, so the list doesn't shuffle for no reason.
 */
export function orderPairs(
  ids: readonly string[],
  rows: Readonly<Record<string, SortableRow | undefined>>,
  favorites: readonly string[],
  sort: Sort,
): string[] {
  const starred = new Set(favorites);
  const compare = (a: string, b: string): number => {
    if (!sort) return 0;
    const sign = sort.dir === "asc" ? 1 : -1;
    if (sort.key === "pair") return sign * a.localeCompare(b);
    const ra = rows[a];
    const rb = rows[b];
    if (!ra || !rb) return ra ? -1 : rb ? 1 : 0;
    return sign * (valueOf(sort.key, ra) - valueOf(sort.key, rb));
  };
  // Array.prototype.sort is stable: equal pairs stay in `ids` order.
  return [...ids].sort((a, b) => Number(starred.has(b)) - Number(starred.has(a)) || compare(a, b));
}
