import type { ReconnectInfo, SocketStatus } from "@/lib/net/reconnecting-socket";
import type { Tick } from "./types";

export type ConnectionStatus = "idle" | SocketStatus;
export type { ReconnectInfo };

/** Callbacks a data source uses to talk to the outside world. */
export interface TickSourceHandlers {
  onTick(tick: Tick): void;
  /** `info` is only present for "reconnecting": attempt number and wait time. */
  onStatus(status: ConnectionStatus, info?: ReconnectInfo): void;
  onError?(message: string): void;
  /** A message that failed validation and was dropped (counted in the performance panel). */
  onInvalid?(reason: string): void;
}

/**
 * Common interface for every data source (Coinbase, simulator).
 * The UI only knows this interface, not where the data comes from.
 */
export interface TickSource {
  start(): void;
  stop(): void;
  /** "Drop connection" test button; only sources with a network connection implement it. */
  simulateDrop?(): void;
  /** Skip the wait and retry now (e.g. on the browser's `online` event). */
  retryNow?(): void;
}
