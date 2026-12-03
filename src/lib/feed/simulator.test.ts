import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRODUCT_IDS } from "./products";
import { clampRate, SIM_MAX_RATE, SIM_MIN_RATE, SimulatorFeed } from "./simulator";
import type { ConnectionStatus } from "./source";
import type { Tick } from "./types";

/** Creates a simulator with a synchronous dispatcher and fake clock. */
function setup(rate: number, now: () => number = () => Date.now()) {
  const ticks: Tick[] = [];
  const statuses: ConnectionStatus[] = [];
  const sim = new SimulatorFeed(
    PRODUCT_IDS,
    { onTick: (t) => ticks.push(t), onStatus: (s) => statuses.push(s) },
    { rate, intervalMs: 10, now, dispatch: (emit) => emit() },
  );
  return { sim, ticks, statuses };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SimulatorFeed: rate", () => {
  it.each([10, 100, 1000])("produces ~%i messages in 1 second", (rate) => {
    const { sim, ticks } = setup(rate);
    sim.start();
    vi.advanceTimersByTime(1000);
    sim.stop();
    // ±1 tolerance for floating-point carry
    expect(Math.abs(ticks.length - rate)).toBeLessThanOrEqual(1);
  });

  it("carries the fractional part: 50/s with 10ms pumps → 0.5 per pump, 50 total", () => {
    const { sim, ticks } = setup(50);
    sim.start();
    vi.advanceTimersByTime(1000);
    expect(ticks.length).toBeGreaterThanOrEqual(49);
    expect(ticks.length).toBeLessThanOrEqual(50);
  });

  it("setRate applies immediately without a restart", () => {
    const { sim, ticks } = setup(100);
    sim.start();
    vi.advanceTimersByTime(1000);
    const afterFirst = ticks.length;
    sim.setRate(500);
    vi.advanceTimersByTime(1000);
    expect(Math.abs(ticks.length - afterFirst - 500)).toBeLessThanOrEqual(1);
  });

  it("returning from background: emits at most 250ms worth, not the whole gap", () => {
    let clock = 0;
    const { sim, ticks } = setup(1000, () => clock);
    sim.start();
    clock += 5000; // tab stayed in the background for 5s
    vi.advanceTimersByTime(10);
    expect(ticks.length).toBe(250); // not 5000
  });
});

describe("SimulatorFeed: lifecycle", () => {
  it("start reports open, stop reports closed", () => {
    const { sim, statuses } = setup(100);
    sim.start();
    sim.stop();
    expect(statuses).toEqual(["open", "closed"]);
  });

  it("no messages after stop", () => {
    const { sim, ticks } = setup(100);
    sim.start();
    vi.advanceTimersByTime(500);
    sim.stop();
    const count = ticks.length;
    vi.advanceTimersByTime(1000);
    expect(ticks.length).toBe(count);
  });

  it("calling start twice doesn't start a second generator", () => {
    const { sim, ticks } = setup(100);
    sim.start();
    sim.start();
    vi.advanceTimersByTime(1000);
    expect(ticks.length).toBeLessThanOrEqual(101);
  });
});

describe("SimulatorFeed: latency start point", () => {
  it("receivedAt is the production time: queue wait is included in latency", () => {
    let clock = 1000;
    const queue: Array<() => void> = [];
    const ticks: Tick[] = [];
    const sim = new SimulatorFeed(
      PRODUCT_IDS,
      { onTick: (t) => ticks.push(t), onStatus: () => {} },
      { rate: 1000, intervalMs: 10, now: () => clock, dispatch: (emit) => queue.push(emit) },
    );
    sim.start();
    clock += 10;
    vi.advanceTimersByTime(10); // pump: messages produced at clock = 1010, queued

    clock += 40; // main thread busy for 40ms, messages wait in the queue
    for (const emit of queue) emit();

    expect(ticks.length).toBeGreaterThan(0);
    for (const t of ticks) expect(t.receivedAt).toBe(1010); // not 1050
  });
});

describe("SimulatorFeed: data", () => {
  it("produces valid ticks: known product, positive price, consistent %", () => {
    const { sim, ticks } = setup(1000);
    sim.start();
    vi.advanceTimersByTime(1000);
    for (const t of ticks) {
      expect(PRODUCT_IDS).toContain(t.productId);
      expect(t.price).toBeGreaterThan(0);
      expect(t.changePct24h).toBeCloseTo(((t.price - t.open24h) / t.open24h) * 100);
    }
  });
});

describe("clampRate", () => {
  it("clamps to bounds and handles bad values", () => {
    expect(clampRate(0)).toBe(SIM_MIN_RATE);
    expect(clampRate(99999)).toBe(SIM_MAX_RATE);
    expect(clampRate(Number.NaN)).toBe(100);
    expect(clampRate(123.6)).toBe(124);
  });
});
