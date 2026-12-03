import { describe, expect, it } from "vitest";
import { type FrameScheduler, TickBuffer } from "./tick-buffer";
import type { Tick } from "./types";

/** Manual frame scheduler: frames advance only when the test calls `frame()`. */
function manualScheduler() {
  const callbacks = new Map<number, () => void>();
  let nextId = 1;
  const scheduler: FrameScheduler = {
    request: (cb) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    },
    cancel: (id) => {
      callbacks.delete(id);
    },
  };
  return {
    scheduler,
    pendingFrames: () => callbacks.size,
    frame: () => {
      const cbs = [...callbacks.values()];
      callbacks.clear();
      for (const cb of cbs) cb();
    },
  };
}

function tick(productId: string, price: number): Tick {
  return {
    productId,
    price,
    open24h: 100,
    changePct24h: 0,
    volume24h: 1,
    exchangeTime: 0,
    receivedAt: price,
  };
}

function setup() {
  const frames = manualScheduler();
  const flushes: Tick[][] = [];
  const buffer = new TickBuffer((ticks) => flushes.push(ticks), frames.scheduler);
  return { buffer, flushes, ...frames };
}

describe("TickBuffer: batching", () => {
  it("doesn't flush immediately; flushes on the next frame", () => {
    const { buffer, flushes, frame } = setup();
    buffer.push(tick("BTC-USD", 1));
    expect(flushes).toHaveLength(0);
    frame();
    expect(flushes).toHaveLength(1);
  });

  it("schedules a single frame for many pushes in one frame", () => {
    const { buffer, flushes, frame, pendingFrames } = setup();
    for (let i = 0; i < 100; i++) buffer.push(tick(i % 2 ? "BTC-USD" : "ETH-USD", i));
    expect(pendingFrames()).toBe(1);
    frame();
    expect(flushes).toHaveLength(1);
  });

  it("schedules no frame when there's no data (idle = zero work)", () => {
    const { pendingFrames } = setup();
    expect(pendingFrames()).toBe(0);
  });

  it("a push after a flush schedules a new frame", () => {
    const { buffer, flushes, frame } = setup();
    buffer.push(tick("BTC-USD", 1));
    frame();
    buffer.push(tick("BTC-USD", 2));
    frame();
    expect(flushes.map((f) => f.map((t) => t.price))).toEqual([[1], [2]]);
  });
});

describe("TickBuffer: coalescing", () => {
  it("keeps only the latest value per coin within a frame", () => {
    const { buffer, flushes, frame } = setup();
    buffer.push(tick("BTC-USD", 1));
    buffer.push(tick("ETH-USD", 10));
    buffer.push(tick("BTC-USD", 2));
    buffer.push(tick("BTC-USD", 3));
    frame();

    const [batch] = flushes;
    expect(batch).toHaveLength(2);
    expect(batch?.find((t) => t.productId === "BTC-USD")?.price).toBe(3);
    expect(batch?.find((t) => t.productId === "ETH-USD")?.price).toBe(10);
  });

  it("counts overwritten ticks and resets the counter", () => {
    const { buffer } = setup();
    buffer.push(tick("BTC-USD", 1));
    buffer.push(tick("BTC-USD", 2));
    buffer.push(tick("BTC-USD", 3));
    expect(buffer.takeCoalescedCount()).toBe(2);
    expect(buffer.takeCoalescedCount()).toBe(0);
  });
});

describe("TickBuffer: robustness", () => {
  it("dispose cancels the scheduled frame and drops data", () => {
    const { buffer, flushes, frame, pendingFrames } = setup();
    buffer.push(tick("BTC-USD", 1));
    buffer.dispose();
    expect(pendingFrames()).toBe(0);
    expect(buffer.size).toBe(0);
    frame();
    expect(flushes).toHaveLength(0);
  });

  it("buffer doesn't get stuck if onFlush throws", () => {
    const frames = manualScheduler();
    let shouldThrow = true;
    const received: number[] = [];
    const buffer = new TickBuffer((ticks) => {
      if (shouldThrow) {
        shouldThrow = false;
        throw new Error("render failed");
      }
      received.push(...ticks.map((t) => t.price));
    }, frames.scheduler);

    buffer.push(tick("BTC-USD", 1));
    expect(() => frames.frame()).toThrow("render failed");

    buffer.push(tick("BTC-USD", 2));
    frames.frame();
    expect(received).toEqual([2]);
  });
});
