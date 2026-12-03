import { COINBASE_WS_URL } from "@/lib/feed/coinbase";
import {
  type ReconnectInfo,
  ReconnectingSocket,
  type ReconnectingSocketOptions,
  type SocketStatus,
} from "@/lib/net/reconnecting-socket";
import { OrderBook } from "./order-book";
import { parseBookMessage } from "./parse-book";

/**
 * Connection + book state, as one value the UI can show:
 * - connecting / reconnecting / closed: the socket isn't open.
 * - syncing: open, waiting for a snapshot (after connect, product switch or a bad message).
 * - ready: the book is built from a snapshot and every update since.
 */
export type BookFeedStatus = Exclude<SocketStatus, "open"> | "syncing" | "ready";

export interface BookFeedStats {
  snapshots: number;
  updates: number;
  /** Resubscriptions caused by malformed messages. */
  resyncs: number;
  /** Size of the last snapshot frame (characters) and how long parse + build took (ms). */
  lastSnapshotChars: number;
  lastSnapshotMs: number;
}

export interface BookFeedHandlers {
  /** Called after every change (snapshot, update, status, product). Cheap; throttle in the UI. */
  onChange(): void;
  onError?(message: string): void;
  /**
   * Main-thread time spent parsing + applying one message (ms). The ticker path is measured by
   * measureBusy; without this, a 900 KB snapshot would be invisible to the performance panel.
   */
  onMessageCost?(ms: number): void;
}

export type BookFeedOptions = Partial<
  Pick<
    ReconnectingSocketOptions,
    "url" | "backoff" | "staleAfterMs" | "connectTimeoutMs" | "createSocket" | "now"
  >
>;

/**
 * `level2_batch` needs no authentication (unlike `level2`). `heartbeat` sends one message
 * per second per product, so the watchdog stays fed on quiet pairs (SHIB-USD's book was
 * silent for 3 s even at a busy hour); otherwise it would mistake a healthy connection for a
 * dead one and re-download the snapshot over and over.
 */
const CHANNELS = ["level2_batch", "heartbeat"];

/**
 * Order book feed for ONE selected product, on its own connection (separate from the ticker
 * feed, so 900 KB snapshots and book resyncs never touch the watchlist).
 *
 * No sequence numbers in level2 → whenever continuity is in doubt, start over from a snapshot:
 * - (re)connect: a fresh OrderBook, then subscribe;
 * - product switch: unsubscribe old, subscribe new, fresh OrderBook;
 * - malformed message: unsubscribe + subscribe the same product to get a new snapshot.
 */
export class BookFeed {
  private readonly socket: ReconnectingSocket;
  private readonly handlers: BookFeedHandlers;
  private _productId: string;
  private _book: OrderBook;
  private socketStatus: SocketStatus = "closed";
  private _reconnect: ReconnectInfo | null = null;
  private send: ((data: string) => void) | null = null;
  readonly stats: BookFeedStats = {
    snapshots: 0,
    updates: 0,
    resyncs: 0,
    lastSnapshotChars: 0,
    lastSnapshotMs: 0,
  };

  constructor(productId: string, handlers: BookFeedHandlers, options: BookFeedOptions = {}) {
    this._productId = productId;
    this._book = new OrderBook(productId);
    this.handlers = handlers;

    this.socket = new ReconnectingSocket({
      ...options,
      url: options.url ?? COINBASE_WS_URL,
      onOpen: (send) => {
        // A new connection knows nothing about the old one: start from an empty book.
        this.send = send;
        this._book = new OrderBook(this._productId);
        this.subscribe(this._productId);
      },
      onMessage: (data) => {
        const start = performance.now();
        this.handleMessage(data);
        this.handlers.onMessageCost?.(performance.now() - start);
      },
      onStatus: (status, info) => {
        this.socketStatus = status;
        this._reconnect = info ?? null;
        if (status !== "open") {
          this.send = null;
          // The book can't be trusted across a gap: drop it now, not when the next snapshot comes.
          if (this._book.status === "ready") this._book.reset();
        }
        this.handlers.onChange();
      },
    });
  }

  get productId(): string {
    return this._productId;
  }

  get book(): OrderBook {
    return this._book;
  }

  get status(): BookFeedStatus {
    if (this.socketStatus !== "open") return this.socketStatus;
    return this._book.status;
  }

  /** Attempt number and next retry time while reconnecting. */
  get reconnect(): ReconnectInfo | null {
    return this._reconnect;
  }

  start(): void {
    this.socket.start();
  }

  stop(): void {
    this.socket.stop();
  }

  simulateDrop(): void {
    this.socket.simulateDrop();
  }

  retryNow(): void {
    this.socket.retryNow();
  }

  /** Follow a different product. Messages still in flight for the old one are ignored by the book. */
  setProduct(productId: string): void {
    if (productId === this._productId) return;
    const previous = this._productId;
    this._productId = productId;
    this._book = new OrderBook(productId);
    if (this.send) {
      this.unsubscribe(previous);
      this.subscribe(productId);
    }
    // When not connected, onOpen subscribes to the current product.
    this.handlers.onChange();
  }

  private handleMessage(data: unknown): void {
    const start = performance.now();
    const msg = parseBookMessage(data);
    switch (msg.kind) {
      case "snapshot":
        if (this._book.applySnapshot(msg.snapshot)) {
          this.stats.snapshots++;
          this.stats.lastSnapshotChars = typeof data === "string" ? data.length : 0;
          this.stats.lastSnapshotMs = performance.now() - start;
          this.handlers.onChange();
        }
        break;
      case "update":
        if (this._book.applyUpdate(msg.update)) {
          this.stats.updates++;
          this.handlers.onChange();
        }
        break;
      case "invalid":
        this.resync();
        break;
      case "error":
        this.handlers.onError?.(msg.message);
        break;
      case "subscriptions":
      case "ignored": // heartbeat: its only job is keeping the watchdog fed
        break;
      default: {
        const unreachable: never = msg;
        void unreachable;
      }
    }
  }

  /**
   * A malformed message means an update may have been lost: ask for a fresh snapshot.
   * While already syncing, further bad messages need no action (updates are ignored until the
   * snapshot), which also keeps a burst of bad messages from triggering a burst of resubscribes.
   */
  private resync(): void {
    if (this._book.status !== "ready" || !this.send) return;
    this.stats.resyncs++;
    this._book.reset();
    this.unsubscribe(this._productId);
    this.subscribe(this._productId);
    this.handlers.onChange();
  }

  private subscribe(productId: string): void {
    this.send?.(JSON.stringify({ type: "subscribe", product_ids: [productId], channels: CHANNELS }));
  }

  private unsubscribe(productId: string): void {
    this.send?.(JSON.stringify({ type: "unsubscribe", product_ids: [productId], channels: CHANNELS }));
  }
}
