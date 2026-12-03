import { create } from "zustand";
import { PRODUCT_IDS } from "@/lib/feed/products";
import { SIM_DEFAULT_RATE } from "@/lib/feed/simulator";
import type { ConnectionStatus, ReconnectInfo } from "@/lib/feed/source";
import type { Tick } from "@/lib/feed/types";

export type SourceKind = "coinbase" | "simulator";

export type Direction = "up" | "down" | "none";

/** A table row: the latest tick plus flash info. */
export interface TickRow extends Tick {
  /** Direction of the latest price change. */
  direction: Direction;
  /**
   * Increments on every price change. The UI uses its parity (even/odd)
   * to restart the flash animation.
   */
  flashSeq: number;
}

/**
 * Pure function: previous row + new tick → new row.
 * If the price didn't change, the flash isn't retriggered (volume may change
 * while the price stays the same; we don't want the row flashing for nothing).
 */
export function applyTick(prev: TickRow | undefined, tick: Tick): TickRow {
  if (!prev) return { ...tick, direction: "none", flashSeq: 0 };
  if (tick.price === prev.price) {
    return { ...tick, direction: prev.direction, flashSeq: prev.flashSeq };
  }
  return {
    ...tick,
    direction: tick.price > prev.price ? "up" : "down",
    flashSeq: prev.flashSeq + 1,
  };
}

interface TickerState {
  rows: Record<string, TickRow>;
  status: ConnectionStatus;
  /** Only while status === "reconnecting": attempt number and next try time. */
  reconnect: ReconnectInfo | null;
  /**
   * Since when (Date.now()) the source has been trying but not live. null while open, idle
   * or stopped. Lets the UI say "can't reach Coinbase" after a while, based on time rather
   * than attempt count (a quick drop/recover shouldn't flash a warning).
   */
  offlineSince: number | null;
  lastError: string | null;
  /**
   * Date.now() of the last flush that changed a row. With offlineSince it tells "stale"
   * (we had live data, then lost the connection) apart from "still connecting" (no data yet).
   */
  lastLiveAt: number | null;
  source: SourceKind;
  /**
   * Incremented by the "Drop connection" button. useTickSource subscribes to it and
   * calls simulateDrop() on the running source (same pattern as simRate).
   */
  dropRequests: number;
  /** The pair the detail panels (order book, chart) follow. Always one of PRODUCT_IDS. */
  selectedProductId: string;
  /** Simulator messages per second. */
  simRate: number;
  /**
   * Applies one frame's worth of ticks with a SINGLE store update.
   * Returns how many were dropped as out of order (older than what's on screen).
   */
  applyTicks(ticks: readonly Tick[]): number;
  setStatus(status: ConnectionStatus, info?: ReconnectInfo): void;
  setError(message: string): void;
  setSource(source: SourceKind): void;
  setSimRate(rate: number): void;
  requestDrop(): void;
  /** Ignores ids that aren't in the watchlist. */
  selectProduct(productId: string): void;
}

export const useTickerStore = create<TickerState>()((set) => ({
  rows: {},
  status: "idle",
  reconnect: null,
  offlineSince: null,
  lastError: null,
  lastLiveAt: null,
  dropRequests: 0,
  selectedProductId: PRODUCT_IDS[0],
  source: "coinbase",
  simRate: SIM_DEFAULT_RATE,

  // OPTIMIZED: called at most once per frame by TickBuffer.
  // Rows that didn't change keep their object identity, so each row's selector
  // returns the same reference and that row doesn't re-render.
  // A tick older than the row on screen is dropped: after a reconnect, the old and new
  // streams must not mix (a late message from before the drop can't move the price back).
  applyTicks: (ticks) => {
    let dropped = 0;
    set((state) => {
      if (ticks.length === 0) return state;
      const rows = { ...state.rows };
      let changed = false;
      for (const tick of ticks) {
        const prev = rows[tick.productId];
        if (prev && tick.exchangeTime < prev.exchangeTime) {
          dropped++;
          continue;
        }
        rows[tick.productId] = applyTick(prev, tick);
        changed = true;
      }
      return changed ? { rows, lastLiveAt: Date.now() } : state;
    });
    return dropped;
  },

  // Clear the last error once the connection is open again: it's no longer current.
  setStatus: (status, info) =>
    set((state) => ({
      status,
      reconnect: status === "reconnecting" ? (info ?? null) : null,
      offlineSince:
        status === "connecting" || status === "reconnecting"
          ? (state.offlineSince ?? Date.now()) // keep the start of the current outage
          : null,
      lastError: status === "open" ? null : state.lastError,
    })),
  setError: (message) => set({ lastError: message }),

  // Rows are cleared when the source changes: simulator prices would mix with real ones.
  setSource: (source) =>
    set((state) =>
      state.source === source
        ? state
        : {
            source,
            rows: {},
            status: "idle",
            reconnect: null,
            offlineSince: null,
            lastError: null,
            lastLiveAt: null,
          },
    ),
  setSimRate: (simRate) => set({ simRate }),
  requestDrop: () => set((state) => ({ dropRequests: state.dropRequests + 1 })),
  selectProduct: (productId) =>
    set((state) =>
      state.selectedProductId === productId ||
      !(PRODUCT_IDS as readonly string[]).includes(productId)
        ? state // no-op: no new state object, no subscriber notified
        : { selectedProductId: productId },
    ),
}));

/**
 * Data on screen is stale: we had live data, and the source is now trying to reconnect.
 * Connection-level on purpose: a quiet pair with no trades for a minute isn't stale, its last
 * price is still the latest one.
 */
export const selectStaleSince = (s: TickerState): number | null =>
  s.offlineSince !== null && s.lastLiveAt !== null ? s.lastLiveAt : null;
