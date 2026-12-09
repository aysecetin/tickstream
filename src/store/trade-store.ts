import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "@/lib/safe-storage";
import type { TradeSide } from "@/lib/trade/fill";
import { applyFillToCost } from "@/lib/trade/portfolio";

/** Every simulated account starts here. Play money, clearly labeled in the UI. */
export const STARTING_USD = 10_000;
/**
 * Orders kept for the trade history (newest first). About 200 bytes each in localStorage, so
 * 500 is ~100 KB, well under the ~5 MB a site gets. Older ones drop off; balances, cost basis
 * and realized P&L are tracked separately and stay correct.
 */
export const MAX_ORDERS = 500;

export interface SimOrder {
  id: number;
  productId: string;
  side: TradeSide;
  base: number;
  quote: number;
  avgPrice: number;
  /** Date.now() at confirmation. */
  at: number;
  /**
   * Profit/loss this order locked in: 0 for a buy, null for a sell whose cost was unknown.
   * Missing on orders saved before it was recorded (shown as unknown, never guessed).
   */
  realized?: number | null;
}

export interface Fill {
  productId: string;
  side: TradeSide;
  base: number;
  quote: number;
  avgPrice: number;
}

interface TradeState {
  /** Keyed by currency: "USD", "BTC", "ETH"… Missing = 0. */
  balances: Record<string, number>;
  orders: SimOrder[];
  /**
   * Total cost of the coins held, per currency (quantities live in `balances`). null = unknown.
   * Tracked here, not derived from `orders`, which only keeps the newest ones.
   */
  costBasis: Record<string, number | null>;
  /** Profit/loss locked in by sells whose cost was known. */
  realizedPnl: number;
  /** True if some sells aren't in realizedPnl because their cost was unknown. */
  realizedIncomplete: boolean;
  /** Applies a confirmed simulated fill to the balances and records it. */
  execute(fill: Fill): SimOrder;
  reset(): void;
}

type SavedState = Pick<TradeState, "balances" | "orders" | "costBasis" | "realizedPnl" | "realizedIncomplete">;

const initial = (): SavedState => ({
  balances: { USD: STARTING_USD },
  orders: [],
  costBasis: {},
  realizedPnl: 0,
  realizedIncomplete: false,
});

/**
 * Version 1 saves have no cost basis. What was paid for those coins is marked unknown rather
 * than guessed (today's price would show a made-up "no profit, no loss").
 */
export function migrateAccount(saved: unknown, version: number): SavedState {
  const old = { ...initial(), ...(saved as Partial<SavedState>) };
  if (version >= 2) return old;
  const costBasis: SavedState["costBasis"] = {};
  for (const [coin, qty] of Object.entries(old.balances)) {
    if (coin !== "USD" && qty > 0) costBasis[coin] = null;
  }
  return { ...old, costBasis, realizedIncomplete: old.orders.some((o) => o.side === "sell") };
}

/** Floating-point dust (5e-17 BTC left after selling "all") shows as a tiny non-zero balance. */
const clean = (n: number) => (Math.abs(n) < 1e-10 ? 0 : n);

/**
 * The simulated account. Kept in localStorage so a reload doesn't wipe it, and only there:
 * nothing about it leaves the browser.
 *
 * skipHydration: the server render (and the first client render) can't see localStorage, so
 * both show the starting balance; `rehydrateTradeStore()` loads the saved one after mount.
 * Reading storage during the first render would make it differ from the server HTML.
 */
export const useTradeStore = create<TradeState>()(
  persist(
    (set, get) => ({
      ...initial(),
      execute: (fill) => {
        const base = fill.productId.split("-")[0] ?? fill.productId;
        const now = Date.now();
        // Two orders in the same millisecond still get different ids (React keys, CSV rows).
        const id = Math.max(now, (get().orders[0]?.id ?? 0) + 1);
        const b = { ...get().balances };
        const usd = b.USD ?? 0;
        const coins = b[base] ?? 0;
        const update = applyFillToCost(coins, get().costBasis[base] ?? null, fill);
        const order: SimOrder = { ...fill, id, at: now, realized: update.realized };
        if (fill.side === "buy") {
          b.USD = clean(usd - fill.quote);
          b[base] = clean(coins + fill.base);
        } else {
          b.USD = clean(usd + fill.quote);
          b[base] = clean(coins - fill.base);
        }
        const costBasis = { ...get().costBasis, [base]: update.cost };
        if (b[base] === 0) delete costBasis[base];
        set({
          balances: b,
          orders: [order, ...get().orders].slice(0, MAX_ORDERS),
          costBasis,
          realizedPnl: get().realizedPnl + (update.realized ?? 0),
          realizedIncomplete: get().realizedIncomplete || update.realized === null,
        });
        return order;
      },
      reset: () => set(initial()),
    }),
    {
      name: "tickstream-sim-account",
      version: 2,
      migrate: migrateAccount,
      // No storage (tests, server, blocked site data): falls back to memory instead of throwing.
      storage: createJSONStorage(safeLocalStorage),
      partialize: (s): SavedState => ({
        balances: s.balances,
        orders: s.orders,
        costBasis: s.costBasis,
        realizedPnl: s.realizedPnl,
        realizedIncomplete: s.realizedIncomplete,
      }),
      skipHydration: true,
    },
  ),
);

/** Called once after mount. Storage can be blocked (private mode): then the account just isn't saved. */
export function rehydrateTradeStore(): void {
  try {
    void useTradeStore.persist.rehydrate();
  } catch {
    // keep the in-memory account
  }
}
