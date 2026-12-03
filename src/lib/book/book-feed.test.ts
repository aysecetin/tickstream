import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeWebSocket } from "@/test/fake-websocket";
import { BookFeed } from "./book-feed";

function snapshot(productId: string, bid = "100", ask = "101") {
  return { type: "snapshot", product_id: productId, bids: [[bid, "1"]], asks: [[ask, "1"]] };
}

function update(productId: string, changes: [string, string, string][]) {
  return { type: "l2update", product_id: productId, changes, time: "2026-12-03T00:00:00Z" };
}

function setup(productId = "BTC-USD") {
  const sockets: FakeWebSocket[] = [];
  const errors: string[] = [];
  let changes = 0;
  const feed = new BookFeed(
    productId,
    { onChange: () => changes++, onError: (m) => errors.push(m) },
    {
      backoff: { random: () => 0.999999 },
      createSocket: () => {
        const ws = new FakeWebSocket();
        sockets.push(ws);
        return ws;
      },
    },
  );
  const ws = () => {
    const last = sockets.at(-1);
    if (!last) throw new Error("no socket");
    return last;
  };
  /** Start, open, and deliver a snapshot: a ready book. */
  const ready = () => {
    feed.start();
    ws().serverOpen();
    ws().serverJson(snapshot(productId));
  };
  return { feed, sockets, ws, ready, errors, changes: () => changes };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("BookFeed: lifecycle", () => {
  it("connecting → syncing on open (subscribes to book + heartbeat) → ready on snapshot", () => {
    const { feed, ws } = setup();
    feed.start();
    expect(feed.status).toBe("connecting");

    ws().serverOpen();
    expect(feed.status).toBe("syncing");
    expect(ws().sentJson()).toEqual([
      { type: "subscribe", product_ids: ["BTC-USD"], channels: ["level2_batch", "heartbeat"] },
    ]);

    ws().serverJson(snapshot("BTC-USD"));
    expect(feed.status).toBe("ready");
    expect(feed.book.view(1).spread).toBe(1);
  });

  it("applies updates and notifies; heartbeats are harmless", () => {
    const { feed, ws, ready, changes } = setup();
    ready();
    const before = changes();
    ws().serverJson(update("BTC-USD", [["buy", "100.5", "2"]]));
    ws().serverJson({ type: "heartbeat", product_id: "BTC-USD", sequence: 1, time: "x" });
    expect(feed.book.view(1).bids[0]?.priceText).toBe("100.5");
    expect(changes()).toBe(before + 1);
    expect(feed.stats).toMatchObject({ snapshots: 1, updates: 1 });
  });

  it("records the snapshot's size and processing time", () => {
    const { feed, ready } = setup();
    ready();
    expect(feed.stats.lastSnapshotChars).toBeGreaterThan(0);
    expect(feed.stats.lastSnapshotMs).toBeGreaterThanOrEqual(0);
  });
});

describe("BookFeed: cost reporting", () => {
  it("reports the processing time of every message", () => {
    const costs: number[] = [];
    const sockets: FakeWebSocket[] = [];
    const feed = new BookFeed(
      "BTC-USD",
      { onChange: () => {}, onMessageCost: (ms) => costs.push(ms) },
      { createSocket: () => { const ws = new FakeWebSocket(); sockets.push(ws); return ws; } },
    );
    feed.start();
    sockets[0]?.serverOpen();
    sockets[0]?.serverJson(snapshot("BTC-USD"));
    sockets[0]?.serverJson({ type: "heartbeat", product_id: "BTC-USD" });
    expect(costs).toHaveLength(2);
    expect(costs.every((ms) => ms >= 0)).toBe(true);
  });
});

describe("BookFeed: product switch", () => {
  it("unsubscribes the old product, subscribes the new one, waits for its snapshot", () => {
    const { feed, ws, ready } = setup();
    ready();
    ws().sent = [];

    feed.setProduct("ETH-USD");
    expect(feed.status).toBe("syncing");
    expect(feed.book.productId).toBe("ETH-USD");
    expect(ws().sentJson()).toEqual([
      { type: "unsubscribe", product_ids: ["BTC-USD"], channels: ["level2_batch", "heartbeat"] },
      { type: "subscribe", product_ids: ["ETH-USD"], channels: ["level2_batch", "heartbeat"] },
    ]);

    ws().serverJson(update("BTC-USD", [["buy", "100", "9"]])); // in flight from the old product
    ws().serverJson(snapshot("ETH-USD", "2000", "2001"));
    expect(feed.status).toBe("ready");
    expect(feed.book.view(1).bids[0]?.priceText).toBe("2000");
  });

  it("A → B → A quickly: stale updates of the first A subscription can't touch the new book", () => {
    const { feed, ws, ready } = setup("BTC-USD");
    ready();
    feed.setProduct("ETH-USD");
    feed.setProduct("BTC-USD");
    // Old BTC updates still in flight arrive BEFORE the new snapshot (one socket = FIFO).
    ws().serverJson(update("BTC-USD", [["buy", "999", "1"]]));
    expect(feed.book.view(10).bids).toEqual([]); // syncing: ignored

    ws().serverJson(snapshot("BTC-USD", "100", "101"));
    expect(feed.book.view(10).bids.map((l) => l.priceText)).toEqual(["100"]);
  });

  it("switching while disconnected subscribes the new product on the next open", () => {
    const { feed, ws } = setup();
    feed.start();
    feed.setProduct("SOL-USD");
    expect(ws().sent).toEqual([]); // nothing to send on a socket that isn't open
    ws().serverOpen();
    expect(ws().sentJson()).toEqual([
      { type: "subscribe", product_ids: ["SOL-USD"], channels: ["level2_batch", "heartbeat"] },
    ]);
  });

  it("selecting the same product again does nothing", () => {
    const { feed, ws, ready } = setup();
    ready();
    ws().sent = [];
    feed.setProduct("BTC-USD");
    expect(ws().sent).toEqual([]);
    expect(feed.status).toBe("ready");
  });
});

describe("BookFeed: resync", () => {
  it("drop: the book is invalidated immediately; after reconnect it resubscribes and waits", () => {
    const { feed, sockets, ws, ready } = setup();
    ready();
    feed.simulateDrop();
    expect(feed.status).toBe("reconnecting");
    expect(feed.book.view(10)).toMatchObject({ bids: [], asks: [], status: "syncing" });

    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    ws().serverOpen();
    expect(feed.status).toBe("syncing");
    expect(ws().sentJson()[0]).toMatchObject({ type: "subscribe", product_ids: ["BTC-USD"] });

    ws().serverJson(snapshot("BTC-USD"));
    expect(feed.status).toBe("ready");
  });

  it("a malformed message while ready → reset + resubscribe for a fresh snapshot", () => {
    const { feed, ws, ready } = setup();
    ready();
    ws().sent = [];
    ws().serverJson({ type: "l2update", product_id: "BTC-USD", changes: [["hold", "1", "1"]] });

    expect(feed.status).toBe("syncing");
    expect(feed.stats.resyncs).toBe(1);
    expect(ws().sentJson().map((m) => (m as { type: string }).type)).toEqual([
      "unsubscribe",
      "subscribe",
    ]);
  });

  it("more bad messages while already syncing don't trigger more resubscribes", () => {
    const { feed, ws, ready } = setup();
    ready();
    ws().serverMessage("{broken");
    ws().serverMessage("{broken");
    ws().serverMessage("{broken");
    expect(feed.stats.resyncs).toBe(1);
  });

  it("forwards Coinbase error messages", () => {
    const { ws, ready, errors } = setup();
    ready();
    ws().serverJson({ type: "error", message: "Failed to subscribe", reason: "bad product" });
    expect(errors).toEqual(["Failed to subscribe: bad product"]);
  });

  it("stop closes everything: status closed, no reconnect", () => {
    const { feed, sockets, ready } = setup();
    ready();
    feed.stop();
    vi.advanceTimersByTime(60_000);
    expect(feed.status).toBe("closed");
    expect(sockets).toHaveLength(1);
  });
});
