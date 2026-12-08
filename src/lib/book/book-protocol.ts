import type { BookClientState } from "./book-state";

/**
 * Messages between the main thread and the order book Worker.
 *
 * The WebSocket itself stays on the main thread (the Worker asks for it to be opened, and gets
 * its events forwarded). The Worker owns everything expensive: parsing ~900 KB snapshots,
 * building and updating the 34,000-level book, and formatting the ladder.
 * Why not open the socket in the Worker? Playwright's WebSocket routing only sees sockets made
 * by the page, so the end-to-end tests could no longer replace Coinbase with a fake.
 */

export type ToWorker =
  | { kind: "start"; productId: string }
  | { kind: "set-product"; productId: string }
  | { kind: "drop" }
  | { kind: "retry-now" }
  | { kind: "stop" }
  | SocketEvent;

export type SocketEvent =
  | { kind: "socket-open"; id: number }
  | { kind: "socket-message"; id: number; data: string }
  | { kind: "socket-close"; id: number; code: number; reason: string }
  | { kind: "socket-error"; id: number };

export type FromWorker =
  | { kind: "open-socket"; id: number; url: string }
  | { kind: "send"; id: number; data: string }
  | { kind: "close-socket"; id: number; code?: number; reason?: string }
  | { kind: "state"; state: BookClientState }
  | { kind: "error"; message: string };
