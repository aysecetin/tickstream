import { type Level, SortedLevels } from "./sorted-levels";

export type BookSide = "buy" | "sell";
export type BookChange = readonly [side: BookSide, priceText: string, sizeText: string];

export interface BookSnapshot {
  productId: string;
  bids: ReadonlyArray<readonly [string, string]>;
  asks: ReadonlyArray<readonly [string, string]>;
}

export interface BookUpdate {
  productId: string;
  changes: readonly BookChange[];
}

/**
 * "syncing": waiting for a snapshot; nothing shown is trustworthy.
 * "ready": built from a snapshot plus every update since.
 */
export type BookStatus = "syncing" | "ready";

export interface BookView {
  productId: string;
  status: BookStatus;
  bids: Level[];
  asks: Level[];
  /** bestAsk − bestBid; null if a side is empty or the book isn't ready. */
  spread: number | null;
  /** Total number of levels held (both sides), for the UI and measurements. */
  depth: number;
}

/**
 * An order book for ONE product, built from a snapshot and kept current by updates.
 *
 * Coinbase's level2 messages carry no sequence number, so a missed update can't be detected.
 * The rule is therefore conservative: whenever continuity is in doubt (reconnect, product
 * switch, malformed message), `reset()` and wait for a fresh snapshot. Updates that arrive
 * before a snapshot are ignored: applying them would present an incomplete book as complete.
 */
export class OrderBook {
  readonly productId: string;
  readonly bids = new SortedLevels("desc");
  readonly asks = new SortedLevels("asc");
  private _status: BookStatus = "syncing";
  /** Increments on every change; lets the UI skip work when nothing changed. */
  private _version = 0;

  constructor(productId: string) {
    this.productId = productId;
  }

  get status(): BookStatus {
    return this._status;
  }

  get version(): number {
    return this._version;
  }

  applySnapshot(snapshot: BookSnapshot): boolean {
    if (snapshot.productId !== this.productId) return false;
    this.bids.load(snapshot.bids);
    this.asks.load(snapshot.asks);
    this._status = "ready";
    this._version++;
    return true;
  }

  /** Returns false (and changes nothing) if the book isn't ready or the product doesn't match. */
  applyUpdate(update: BookUpdate): boolean {
    if (this._status !== "ready" || update.productId !== this.productId) return false;
    for (const [side, priceText, sizeText] of update.changes) {
      (side === "buy" ? this.bids : this.asks).set(priceText, sizeText);
    }
    this._version++;
    return true;
  }

  /** Drops everything and waits for a new snapshot. */
  reset(): void {
    this.bids.clear();
    this.asks.clear();
    this._status = "syncing";
    this._version++;
  }

  view(levels: number): BookView {
    const ready = this._status === "ready";
    const bestBid = this.bids.best();
    const bestAsk = this.asks.best();
    return {
      productId: this.productId,
      status: this._status,
      bids: ready ? this.bids.top(levels) : [],
      asks: ready ? this.asks.top(levels) : [],
      spread: ready && bestBid && bestAsk ? bestAsk.price - bestBid.price : null,
      depth: this.bids.length + this.asks.length,
    };
  }
}
