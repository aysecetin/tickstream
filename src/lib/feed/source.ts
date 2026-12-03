import type { Tick } from "./types";

export type ConnectionStatus = "idle" | "connecting" | "open" | "closed";

/** Callbacks a data source uses to talk to the outside world. */
export interface TickSourceHandlers {
  onTick(tick: Tick): void;
  onStatus(status: ConnectionStatus): void;
  onError?(message: string): void;
}

/**
 * Common interface for every data source (Coinbase, simulator).
 * The UI only knows this interface, not where the data comes from.
 */
export interface TickSource {
  start(): void;
  stop(): void;
}
