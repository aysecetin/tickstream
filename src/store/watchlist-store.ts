import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "@/lib/safe-storage";
import { nextSort, type Sort, SORT_KEYS, type SortKey } from "@/lib/watchlist/sort";

interface WatchlistState {
  /** Product ids the user starred. */
  favorites: string[];
  sort: Sort;
  toggleFavorite(productId: string): void;
  /** Header click: see nextSort. */
  cycleSort(key: SortKey): void;
}

type SavedState = Pick<WatchlistState, "favorites" | "sort">;

/** Saved data can be anything (edited by hand, older app): keep only what makes sense. */
export function readSaved(saved: unknown): SavedState {
  const s = (saved ?? {}) as { favorites?: unknown; sort?: { key?: unknown; dir?: unknown } | null };
  const favorites = Array.isArray(s.favorites) ? s.favorites.filter((f): f is string => typeof f === "string") : [];
  const key = SORT_KEYS.find((k) => k === s.sort?.key);
  const dir = s.sort?.dir;
  return { favorites, sort: key && (dir === "asc" || dir === "desc") ? { key, dir } : null };
}

/** Favorites and sort order, kept in this browser. Loaded after mount (see trade-store for why). */
export const useWatchlistStore = create<WatchlistState>()(
  persist(
    (set) => ({
      favorites: [],
      sort: null,
      toggleFavorite: (productId) =>
        set((s) => ({
          favorites: s.favorites.includes(productId)
            ? s.favorites.filter((f) => f !== productId)
            : [...s.favorites, productId],
        })),
      cycleSort: (key) => set((s) => ({ sort: nextSort(s.sort, key) })),
    }),
    {
      name: "tickstream-watchlist",
      version: 1,
      storage: createJSONStorage(safeLocalStorage),
      partialize: (s): SavedState => ({ favorites: s.favorites, sort: s.sort }),
      merge: (saved, current) => ({ ...current, ...readSaved(saved) }),
      skipHydration: true,
    },
  ),
);

export function rehydrateWatchlistStore(): void {
  try {
    void useWatchlistStore.persist.rehydrate();
  } catch {
    // storage blocked: favorites just aren't saved
  }
}
