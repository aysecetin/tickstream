import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { TradeSide } from "@/lib/trade/fill";

/** Every simulated account starts here. Play money, clearly labeled in the UI. */
export const STARTING_USD = 10_000;
/** Recent orders kept for the list under the ticket. */
const MAX_ORDERS = 20;

export interface SimOrder {
  id: number;
  productId: string;
  side: TradeSide;
  base: number;
  quote: number;
  avgPrice: number;
  /** Date.now() at confirmation. */
  at: number;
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
  /** Applies a confirmed simulated fill to the balances and records it. */
  execute(fill: Fill): SimOrder;
  reset(): void;
}

const initial = (): Pick<TradeState, "balances" | "orders"> => ({ balances: { USD: STARTING_USD }, orders: [] });

const noStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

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
        const order: SimOrder = { ...fill, id: Date.now(), at: Date.now() };
        const b = { ...get().balances };
        const usd = b.USD ?? 0;
        const coins = b[base] ?? 0;
        if (fill.side === "buy") {
          b.USD = clean(usd - fill.quote);
          b[base] = clean(coins + fill.base);
        } else {
          b.USD = clean(usd + fill.quote);
          b[base] = clean(coins - fill.base);
        }
        set({ balances: b, orders: [order, ...get().orders].slice(0, MAX_ORDERS) });
        return order;
      },
      reset: () => set(initial()),
    }),
    {
      name: "tickstream-sim-account",
      version: 1,
      // No storage (tests, server, blocked site data): fall back to memory instead of throwing.
      storage: createJSONStorage(() => {
        try {
          if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
        } catch {
          // access itself can throw when site data is blocked
        }
        return noStorage;
      }),
      partialize: (s) => ({ balances: s.balances, orders: s.orders }),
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
