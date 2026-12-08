import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FromWorker } from "./book-protocol";
import { levelsOf } from "./book-state";
import { createBookWorkerHost, FLUSH_MS } from "./book-worker-host";

const CHANNELS = ["level2_batch", "heartbeat"];

function snapshot(productId: string, bids: [string, string][], asks: [string, string][]) {
  return JSON.stringify({ type: "snapshot", product_id: productId, bids, asks });
}

/** A host plus a record of everything it posted, and helpers to play the main thread's part. */
function setup() {
  const posts: { msg: FromWorker; transfer?: Transferable[] }[] = [];
  const handle = createBookWorkerHost((msg, transfer) => posts.push({ msg, transfer }), {
    visibleLevels: 2,
    deepLevels: 3,
    feed: { backoff: { random: () => 0.999999 } },
  });
  const of = <K extends FromWorker["kind"]>(kind: K) =>
    posts.map((p) => p.msg).filter((m): m is Extract<FromWorker, { kind: K }> => m.kind === kind);
  const lastSocketId = () => {
    const open = of("open-socket").at(-1);
    if (!open) throw new Error("no socket requested");
    return open.id;
  };
  const sent = () => of("send").map((m) => JSON.parse(m.data) as unknown);
  const states = () => posts.filter((p) => p.msg.kind === "state");
  const lastState = () => {
    const s = of("state").at(-1);
    if (!s) throw new Error("no state posted");
    return s.state;
  };
  /** Start, let the main thread "open" the socket, deliver a snapshot, wait for the flush. */
  const ready = (productId = "BTC-USD") => {
    handle({ kind: "start", productId });
    handle({ kind: "socket-open", id: lastSocketId() });
    handle({
      kind: "socket-message",
      id: lastSocketId(),
      data: snapshot(productId, [["100", "1"], ["99", "2"], ["98", "3"], ["97", "4"]], [["101", "1"], ["102", "2"]]),
    });
    vi.advanceTimersByTime(FLUSH_MS);
  };
  return { handle, posts, of, lastSocketId, sent, states, lastState, ready };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("book worker host: socket proxy", () => {
  it("asks the main thread for a Coinbase socket and subscribes once it's open", () => {
    const { handle, of, lastSocketId, sent } = setup();
    handle({ kind: "start", productId: "BTC-USD" });
    expect(of("open-socket")).toEqual([{ kind: "open-socket", id: 1, url: "wss://ws-feed.exchange.coinbase.com" }]);
    expect(sent()).toEqual([]); // nothing is sent before open

    handle({ kind: "socket-open", id: lastSocketId() });
    expect(sent()).toEqual([{ type: "subscribe", product_ids: ["BTC-USD"], channels: CHANNELS }]);
  });

  it("a socket closed by the main thread reconnects through a new socket after backoff", () => {
    const { handle, of, ready, lastSocketId, lastState } = setup();
    ready();
    handle({ kind: "socket-close", id: lastSocketId(), code: 1006, reason: "" });
    vi.advanceTimersByTime(FLUSH_MS);
    expect(lastState().status).toBe("reconnecting");
    expect(lastState().reconnect?.attempt).toBe(1);

    vi.advanceTimersByTime(1_000);
    expect(of("open-socket")).toHaveLength(2);
    expect(lastSocketId()).toBe(2);
  });

  it("Drop connection closes the real socket, and events from it are ignored afterwards", () => {
    const { handle, of, ready, lastState } = setup();
    ready();
    handle({ kind: "drop" });
    expect(of("close-socket")).toEqual([{ kind: "close-socket", id: 1, code: undefined, reason: undefined }]);

    // A message still in flight from the dropped socket must not reach the book.
    handle({ kind: "socket-message", id: 1, data: snapshot("BTC-USD", [["1", "1"]], [["2", "1"]]) });
    vi.advanceTimersByTime(FLUSH_MS);
    expect(lastState().status).toBe("reconnecting");
  });

  it("a socket dropped while still connecting is closed as soon as it opens", () => {
    const { handle, of, lastSocketId } = setup();
    handle({ kind: "start", productId: "BTC-USD" });
    handle({ kind: "drop" });
    expect(of("close-socket")).toEqual([]);
    handle({ kind: "socket-open", id: lastSocketId() });
    expect(of("close-socket")).toHaveLength(1);
  });
});

describe("book worker host: states", () => {
  it("posts a ready state with a formatted ladder, deep arrays and stats", () => {
    const { ready, lastState } = setup();
    ready();
    const s = lastState();
    expect(s.status).toBe("ready");
    expect(s.productId).toBe("BTC-USD");
    expect(s.depth).toBe(6);
    expect(s.ladder?.bids.map((r) => r.priceText)).toEqual(["100", "99"]); // visibleLevels = 2
    expect(s.ladder?.spreadText).toBe("1");
    expect(levelsOf(s.bids, 10)).toEqual([
      { price: 100, size: 1 },
      { price: 99, size: 2 },
      { price: 98, size: 3 }, // deepLevels = 3
    ]);
    expect(levelsOf(s.asks, 1)).toEqual([{ price: 101, size: 1 }]);
    expect(s.stats.snapshots).toBe(1);
  });

  it("transfers the deep arrays instead of copying them", () => {
    const { ready, posts } = setup();
    ready();
    const post = posts.findLast((p) => p.msg.kind === "state");
    expect(post?.transfer).toHaveLength(4);
    expect(post?.transfer?.every((t) => t instanceof ArrayBuffer)).toBe(true);
  });

  it("coalesces a burst of changes into one post per flush window", () => {
    const { handle, ready, states, lastSocketId } = setup();
    ready();
    const before = states().length;
    for (let i = 0; i < 20; i++) {
      handle({
        kind: "socket-message",
        id: lastSocketId(),
        data: JSON.stringify({ type: "l2update", product_id: "BTC-USD", changes: [["buy", "100", String(i + 1)]] }),
      });
    }
    expect(states().length).toBe(before);
    vi.advanceTimersByTime(FLUSH_MS);
    expect(states().length).toBe(before + 1);
  });

  it("the visible key changes only when something visible changes", () => {
    const { handle, ready, lastState, lastSocketId } = setup();
    ready();
    const key = lastState().key;
    const send = (changes: [string, string, string][]) => {
      handle({ kind: "socket-message", id: lastSocketId(), data: JSON.stringify({ type: "l2update", product_id: "BTC-USD", changes }) });
      vi.advanceTimersByTime(FLUSH_MS);
    };
    send([["buy", "97", "9"]]); // 4th bid: below the 2 visible levels
    expect(lastState().key).toBe(key);
    send([["buy", "100", "5"]]); // best bid's size
    expect(lastState().key).not.toBe(key);
  });

  it("a product switch resubscribes and posts a syncing state for the new pair", () => {
    const { handle, ready, sent, lastState } = setup();
    ready();
    handle({ kind: "set-product", productId: "ETH-USD" });
    expect(sent().slice(-2)).toEqual([
      { type: "unsubscribe", product_ids: ["BTC-USD"], channels: CHANNELS },
      { type: "subscribe", product_ids: ["ETH-USD"], channels: CHANNELS },
    ]);
    vi.advanceTimersByTime(FLUSH_MS);
    expect(lastState()).toMatchObject({ productId: "ETH-USD", status: "syncing", ladder: null });
    expect(lastState().bids.prices.length).toBe(0);
  });

  it("a malformed message asks for a fresh snapshot", () => {
    const { handle, ready, sent, lastState, lastSocketId } = setup();
    ready();
    handle({ kind: "socket-message", id: lastSocketId(), data: "{not json" });
    vi.advanceTimersByTime(FLUSH_MS);
    expect(lastState().status).toBe("syncing");
    expect(lastState().stats.resyncs).toBe(1);
    expect(sent().slice(-1)).toEqual([{ type: "subscribe", product_ids: ["BTC-USD"], channels: CHANNELS }]);
  });

  it("forwards Coinbase error messages", () => {
    const { handle, ready, of, lastSocketId } = setup();
    ready();
    handle({ kind: "socket-message", id: lastSocketId(), data: JSON.stringify({ type: "error", message: "nope" }) });
    expect(of("error")).toEqual([{ kind: "error", message: "nope" }]);
  });

  it("stop closes the socket and posts nothing more", () => {
    const { handle, ready, of, states, lastSocketId } = setup();
    ready();
    handle({ kind: "socket-message", id: lastSocketId(), data: JSON.stringify({ type: "l2update", product_id: "BTC-USD", changes: [["buy", "100", "7"]] }) });
    handle({ kind: "stop" });
    expect(of("close-socket")).toHaveLength(1);
    const count = states().length;
    vi.advanceTimersByTime(60_000);
    expect(states().length).toBe(count);
  });
});
