import { BookFeed } from "./book-feed";
import type { FromWorker, ToWorker } from "./book-protocol";
import { BOOK_DEEP_LEVELS, BOOK_VISIBLE_LEVELS, type BookClientState, captureState } from "./book-state";

export interface BookClientHandlers {
  /** A new state. From the Worker: up to ~60/s; the caller decides what to render. */
  onState(state: BookClientState): void;
  onError?(message: string): void;
  /**
   * Main-thread time spent on the book (ms): parsing + building in "main" mode, only forwarding
   * socket messages in "worker" mode. Feeds the performance panel's main-thread figure.
   */
  onMainThreadCost?(ms: number): void;
}

/** Where the book is built: in a Web Worker (default) or on the main thread (fallback, `?bookWorker=0`). */
export type BookMode = "worker" | "main";

export interface BookClient {
  readonly mode: BookMode;
  setProduct(productId: string): void;
  simulateDrop(): void;
  retryNow(): void;
  stop(): void;
}

/**
 * Starts an order book feed for `productId`. Prefers a Worker; falls back to the main thread
 * if Workers aren't available, the Worker can't be created, or its script fails to load before
 * its first state (e.g. a Content-Security-Policy that blocks it). The fallback is the build
 * that shipped before the Worker, so the book never stops working because of it.
 */
export function createBookClient(
  productId: string,
  handlers: BookClientHandlers,
  preferWorker = true,
): BookClient {
  if (preferWorker && typeof Worker !== "undefined") {
    try {
      return new WorkerBookClient(productId, handlers);
    } catch {
      // fall through
    }
  }
  return new MainThreadBookClient(productId, handlers);
}

/** BookFeed on the main thread, read once per animation frame after a change. */
class MainThreadBookClient implements BookClient {
  readonly mode = "main";
  private readonly feed: BookFeed;
  private frame = 0;

  constructor(productId: string, private readonly handlers: BookClientHandlers) {
    this.feed = new BookFeed(productId, {
      onChange: () => {
        if (this.frame === 0) this.frame = requestAnimationFrame(this.flush);
      },
      onError: handlers.onError,
      onMessageCost: handlers.onMainThreadCost,
    });
    this.feed.start();
  }

  private flush = () => {
    this.frame = 0;
    this.handlers.onState(captureState(this.feed, BOOK_VISIBLE_LEVELS, BOOK_DEEP_LEVELS));
  };

  setProduct(productId: string): void {
    this.feed.setProduct(productId);
  }
  simulateDrop(): void {
    this.feed.simulateDrop();
  }
  retryNow(): void {
    this.feed.retryNow();
  }
  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.feed.stop();
  }
}

/**
 * The book lives in a Worker; this side owns the real WebSockets the Worker asks for and
 * forwards their events. A forwarded message costs the main thread a string copy, not a parse.
 */
class WorkerBookClient implements BookClient {
  mode: BookMode = "worker";
  private worker: Worker | null;
  private readonly sockets = new Map<number, WebSocket>();
  private productId: string;
  private fallback: MainThreadBookClient | null = null;
  private gotState = false;
  private stopped = false;

  constructor(productId: string, private readonly handlers: BookClientHandlers) {
    this.productId = productId;
    this.worker = new Worker(new URL("./book.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => this.receive(event.data);
    this.worker.onerror = () => {
      // Only a Worker that never worked is replaced; later errors are the feed's own business.
      if (!this.gotState) this.switchToMainThread();
    };
    this.post({ kind: "start", productId });
  }

  private post(msg: ToWorker): void {
    this.worker?.postMessage(msg);
  }

  private receive(msg: FromWorker): void {
    switch (msg.kind) {
      case "state":
        this.gotState = true;
        this.handlers.onState(msg.state);
        break;
      case "error":
        this.handlers.onError?.(msg.message);
        break;
      case "open-socket":
        this.openSocket(msg.id, msg.url);
        break;
      case "send": {
        const ws = this.sockets.get(msg.id);
        if (ws?.readyState === WebSocket.OPEN) ws.send(msg.data);
        break;
      }
      case "close-socket":
        this.closeSocket(msg.id);
        break;
      default: {
        const unreachable: never = msg;
        void unreachable;
      }
    }
  }

  private openSocket(id: number, url: string): void {
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      // Same as a failed connection: the Worker's state machine backs off and retries.
      this.post({ kind: "socket-close", id, code: 1006, reason: "constructor threw" });
      return;
    }
    this.sockets.set(id, ws);
    ws.onopen = () => this.post({ kind: "socket-open", id });
    ws.onmessage = (event: MessageEvent) => {
      const start = performance.now();
      if (typeof event.data === "string") this.post({ kind: "socket-message", id, data: event.data });
      this.handlers.onMainThreadCost?.(performance.now() - start);
    };
    ws.onerror = () => this.post({ kind: "socket-error", id });
    ws.onclose = (event) => {
      this.sockets.delete(id);
      this.post({ kind: "socket-close", id, code: event.code, reason: event.reason });
    };
  }

  private closeSocket(id: number): void {
    const ws = this.sockets.get(id);
    if (!ws) return;
    this.sockets.delete(id);
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    ws.close();
  }

  private closeAllSockets(): void {
    for (const id of [...this.sockets.keys()]) this.closeSocket(id);
  }

  private switchToMainThread(): void {
    if (this.stopped || this.fallback) return;
    this.worker?.terminate();
    this.worker = null;
    this.closeAllSockets();
    this.mode = "main";
    this.fallback = new MainThreadBookClient(this.productId, this.handlers);
  }

  setProduct(productId: string): void {
    this.productId = productId;
    if (this.fallback) this.fallback.setProduct(productId);
    else this.post({ kind: "set-product", productId });
  }
  simulateDrop(): void {
    if (this.fallback) this.fallback.simulateDrop();
    else this.post({ kind: "drop" });
  }
  retryNow(): void {
    if (this.fallback) this.fallback.retryNow();
    else this.post({ kind: "retry-now" });
  }
  stop(): void {
    this.stopped = true;
    this.fallback?.stop();
    this.post({ kind: "stop" });
    this.worker?.terminate();
    this.worker = null;
    this.closeAllSockets();
  }
}
