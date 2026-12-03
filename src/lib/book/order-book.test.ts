import { describe, expect, it } from "vitest";
import { OrderBook } from "./order-book";
import { parseBookMessage } from "./parse-book";

function readyBook() {
  const book = new OrderBook("BTC-USD");
  book.applySnapshot({
    productId: "BTC-USD",
    bids: [["100", "1"], ["99", "2"], ["98", "3"]],
    asks: [["101", "1"], ["102", "2"], ["103", "3"]],
  });
  return book;
}

describe("OrderBook", () => {
  it("starts syncing; a snapshot makes it ready", () => {
    const book = new OrderBook("BTC-USD");
    expect(book.status).toBe("syncing");
    expect(book.view(10).bids).toEqual([]);
    const ready = readyBook();
    expect(ready.status).toBe("ready");
    expect(ready.view(10).depth).toBe(6);
  });

  it("ignores updates before the snapshot (an incomplete book must not look complete)", () => {
    const book = new OrderBook("BTC-USD");
    expect(book.applyUpdate({ productId: "BTC-USD", changes: [["buy", "100", "1"]] })).toBe(false);
    expect(book.view(10).depth).toBe(0);
  });

  it("applies changes to the right side, in order", () => {
    const book = readyBook();
    book.applyUpdate({
      productId: "BTC-USD",
      changes: [
        ["buy", "100.5", "4"], // new best bid
        ["sell", "101", "0"], // best ask removed
        ["sell", "102", "7"], // size replaced
      ],
    });
    const view = book.view(2);
    expect(view.bids.map((l) => l.priceText)).toEqual(["100.5", "100"]);
    expect(view.asks.map((l) => [l.priceText, l.size])).toEqual([["102", 7], ["103", 3]]);
  });

  it("spread = best ask − best bid", () => {
    expect(readyBook().view(1).spread).toBe(1);
  });

  it("ignores messages for another product", () => {
    const book = readyBook();
    expect(book.applyUpdate({ productId: "ETH-USD", changes: [["buy", "200", "1"]] })).toBe(false);
    expect(book.applySnapshot({ productId: "ETH-USD", bids: [], asks: [] })).toBe(false);
    expect(book.view(1).bids[0]?.priceText).toBe("100");
  });

  it("reset empties the book and waits for a new snapshot", () => {
    const book = readyBook();
    book.reset();
    expect(book.status).toBe("syncing");
    expect(book.view(10)).toMatchObject({ bids: [], asks: [], spread: null, depth: 0 });
    expect(book.applyUpdate({ productId: "BTC-USD", changes: [["buy", "1", "1"]] })).toBe(false);
  });

  it("version changes on every mutation (lets the UI skip work)", () => {
    const book = new OrderBook("BTC-USD");
    const v0 = book.version;
    book.applySnapshot({ productId: "BTC-USD", bids: [], asks: [] });
    const v1 = book.version;
    book.applyUpdate({ productId: "BTC-USD", changes: [["buy", "1", "1"]] });
    expect(v1).toBeGreaterThan(v0);
    expect(book.version).toBeGreaterThan(v1);
  });
});

describe("parseBookMessage", () => {
  it("parses a snapshot", () => {
    const msg = parseBookMessage(
      JSON.stringify({
        type: "snapshot",
        product_id: "BTC-USD",
        bids: [["52617.80", "0.01463659"]],
        asks: [["52617.81", "0.00041000"]],
        time: "2026-12-03T15:01:22Z",
      }),
    );
    expect(msg).toEqual({
      kind: "snapshot",
      snapshot: {
        productId: "BTC-USD",
        bids: [["52617.80", "0.01463659"]],
        asks: [["52617.81", "0.00041000"]],
      },
    });
  });

  it("parses an l2update", () => {
    const msg = parseBookMessage(
      JSON.stringify({
        type: "l2update",
        product_id: "BTC-USD",
        changes: [["buy", "52491.50", "0.00000000"]],
        time: "2026-12-03T15:01:22Z",
      }),
    );
    expect(msg).toEqual({
      kind: "update",
      update: { productId: "BTC-USD", changes: [["buy", "52491.50", "0.00000000"]] },
    });
  });

  it.each([
    ["bad side", { type: "l2update", product_id: "X", changes: [["hold", "1", "1"]] }],
    ["numeric price", { type: "l2update", product_id: "X", changes: [["buy", 1, "1"]] }],
    ["one bad change among good ones", { type: "l2update", product_id: "X", changes: [["buy", "1", "1"], ["buy"]] }],
    ["snapshot without asks", { type: "snapshot", product_id: "X", bids: [] }],
    ["snapshot with a bad level", { type: "snapshot", product_id: "X", bids: [["1"]], asks: [] }],
  ])("rejects the whole message when structure is wrong: %s", (_label, payload) => {
    expect(parseBookMessage(JSON.stringify(payload)).kind).toBe("invalid");
  });

  it("handles subscriptions, error and unknown types; never throws on junk", () => {
    expect(parseBookMessage('{"type":"subscriptions","channels":[]}').kind).toBe("subscriptions");
    expect(parseBookMessage('{"type":"error","message":"Failed","reason":"auth"}')).toEqual({
      kind: "error",
      message: "Failed: auth",
    });
    expect(parseBookMessage('{"type":"heartbeat"}').kind).toBe("ignored");
    expect(parseBookMessage("{nope").kind).toBe("invalid");
    expect(parseBookMessage(new ArrayBuffer(2)).kind).toBe("invalid");
  });
});
