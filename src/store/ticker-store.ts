import { create } from "zustand";
import { SIM_DEFAULT_RATE } from "@/lib/feed/simulator";
import type { ConnectionStatus } from "@/lib/feed/source";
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
  lastError: string | null;
  source: SourceKind;
  /** Simulator messages per second. */
  simRate: number;
  pushTick(tick: Tick): void;
  setStatus(status: ConnectionStatus): void;
  setError(message: string): void;
  setSource(source: SourceKind): void;
  setSimRate(rate: number): void;
}

export const useTickerStore = create<TickerState>()((set) => ({
  rows: {},
  status: "idle",
  lastError: null,
  source: "coinbase",
  simRate: SIM_DEFAULT_RATE,

  // NAIVE VERSION: one store update per incoming message.
  // At ~160 msg/s that means ~160 state changes per second, each producing a new
  // `rows` object, so every component subscribed to `rows` re-renders.
  pushTick: (tick) =>
    set((state) => ({
      rows: {
        ...state.rows,
        [tick.productId]: applyTick(state.rows[tick.productId], tick),
      },
    })),

  setStatus: (status) => set({ status }),
  setError: (message) => set({ lastError: message }),

  // Rows are cleared when the source changes: simulator prices would mix with real ones.
  setSource: (source) =>
    set((state) =>
      state.source === source
        ? state
        : { source, rows: {}, status: "idle", lastError: null },
    ),
  setSimRate: (simRate) => set({ simRate }),
}));
