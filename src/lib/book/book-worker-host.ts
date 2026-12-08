import type { WebSocketLike } from "@/lib/net/reconnecting-socket";
import { BookFeed, type BookFeedOptions } from "./book-feed";
import type { FromWorker, ToWorker } from "./book-protocol";
import { captureState, transferablesOf } from "./book-state";

/** Worker → main posts: at most one per this many ms (the book's own feed is batched every 50 ms). */
export const FLUSH_MS = 16;

export interface BookWorkerHostOptions {
  visibleLevels: number;
  deepLevels: number;
  /** Feed overrides for tests (backoff, timers). */
  feed?: Omit<BookFeedOptions, "createSocket">;
}

const OPEN = 1;
const CLOSED = 3;

/**
 * A WebSocket stand-in inside the Worker: the real socket lives on the main thread.
 * `send`/`close` become posts; the main thread forwards the real socket's events back,
 * which `dispatch` turns into the usual handler calls. ReconnectingSocket can't tell the difference.
 */
class ProxySocket implements WebSocketLike {
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;

  constructor(
    readonly id: number,
    private readonly post: (msg: FromWorker) => void,
  ) {}

  send(data: string): void {
    if (this.readyState === OPEN) this.post({ kind: "send", id: this.id, data });
  }

  close(code?: number, reason?: string): void {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    this.post({ kind: "close-socket", id: this.id, code, reason });
  }

  dispatch(msg: Extract<ToWorker, { id: number }>): void {
    switch (msg.kind) {
      case "socket-open":
        this.readyState = OPEN;
        this.onopen?.({} as Event);
        break;
      case "socket-message":
        this.onmessage?.({ data: msg.data } as MessageEvent);
        break;
      case "socket-error":
        this.onerror?.({} as Event);
        break;
      case "socket-close":
        this.readyState = CLOSED;
        this.onclose?.({ code: msg.code, reason: msg.reason } as CloseEvent);
        break;
    }
  }
}

/**
 * The order book side of the Worker, as a plain function so it can be unit-tested without one:
 * `post` is `self.postMessage` in the Worker and a recorder in tests.
 *
 * Runs the unchanged BookFeed (socket state machine + OrderBook) on a proxy socket. After any
 * change it posts one state at most every FLUSH_MS, with the ladder already formatted and the
 * deep levels as transferable arrays.
 */
export function createBookWorkerHost(
  post: (msg: FromWorker, transfer?: Transferable[]) => void,
  options: BookWorkerHostOptions,
): (msg: ToWorker) => void {
  let feed: BookFeed | null = null;
  let nextSocketId = 1;
  const sockets = new Map<number, ProxySocket>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    flushTimer = null;
    if (!feed) return;
    const state = captureState(feed, options.visibleLevels, options.deepLevels);
    post({ kind: "state", state }, transferablesOf(state));
  };
  const scheduleFlush = () => {
    if (flushTimer === null) flushTimer = setTimeout(flush, FLUSH_MS);
  };

  const createSocket = (url: string): WebSocketLike => {
    const socket = new ProxySocket(nextSocketId++, post);
    sockets.set(socket.id, socket);
    post({ kind: "open-socket", id: socket.id, url });
    return socket;
  };

  return (msg) => {
    switch (msg.kind) {
      case "start":
        if (feed) return;
        feed = new BookFeed(
          msg.productId,
          {
            onChange: scheduleFlush,
            onError: (message) => post({ kind: "error", message }),
          },
          { ...options.feed, createSocket },
        );
        feed.start();
        break;
      case "set-product":
        feed?.setProduct(msg.productId);
        break;
      case "drop":
        feed?.simulateDrop();
        break;
      case "retry-now":
        feed?.retryNow();
        break;
      case "stop":
        feed?.stop();
        feed = null;
        if (flushTimer !== null) clearTimeout(flushTimer);
        flushTimer = null;
        break;
      default: {
        const socket = sockets.get(msg.id);
        if (!socket) return;
        socket.dispatch(msg);
        if (msg.kind === "socket-close") sockets.delete(msg.id);
      }
    }
  };
}
