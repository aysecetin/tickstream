import { describe, expect, it } from "vitest";
import { PerfMonitor, percentile } from "./monitor";

function monitorWithClock() {
  let clock = 0;
  const monitor = new PerfMonitor(() => clock);
  return {
    monitor,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe("PerfMonitor", () => {
  it("converts counters to per-second rates using the window length", () => {
    const { monitor, advance } = monitorWithClock();
    for (let i = 0; i < 50; i++) monitor.recordMessage();
    for (let i = 0; i < 30; i++) monitor.recordFrame();
    for (let i = 0; i < 1000; i++) monitor.recordRowRender();
    for (let i = 0; i < 15; i++) monitor.recordBookRender();
    advance(500); // half-second window

    const snap = monitor.snapshot();
    expect(snap.windowMs).toBe(500);
    expect(snap.msgPerSec).toBe(100);
    expect(snap.fps).toBe(60);
    expect(snap.rowRendersPerSec).toBe(2000);
    expect(snap.bookRendersPerSec).toBe(30);
    expect(snap.rendersPerMessage).toBe(20);
  });

  it("computes latency average, p95 and max", () => {
    const { monitor, advance } = monitorWithClock();
    for (let ms = 1; ms <= 100; ms++) monitor.recordLatency(ms);
    advance(1000);

    const snap = monitor.snapshot();
    expect(snap.latencyAvgMs).toBe(50.5);
    expect(snap.latencyP95Ms).toBe(95);
    expect(snap.latencyMaxMs).toBe(100);
    expect(snap.latencySamples).toBe(100);
  });

  it("starts a new window after a snapshot (counters reset)", () => {
    const { monitor, advance } = monitorWithClock();
    monitor.recordMessage();
    monitor.recordLatency(10);
    advance(1000);
    monitor.snapshot();

    advance(1000);
    const snap = monitor.snapshot();
    expect(snap.msgPerSec).toBe(0);
    expect(snap.latencyAvgMs).toBeNull();
    expect(snap.rendersPerMessage).toBeNull();
  });

  it("caps latency samples (memory protection)", () => {
    const { monitor, advance } = monitorWithClock();
    for (let i = 0; i < 10_000; i++) monitor.recordLatency(1);
    advance(1000);
    expect(monitor.snapshot().latencySamples).toBe(5000);
  });
});

describe("PerfMonitor: worst frame", () => {
  it("keeps the longest frame gap of the window, then resets", () => {
    const { monitor, advance } = monitorWithClock();
    monitor.recordFrame(16.7);
    monitor.recordFrame(48);
    monitor.recordFrame(17);
    monitor.recordFrame(); // gap unknown (first frame): counted, not compared
    advance(1000);
    const snap = monitor.snapshot();
    expect(snap.worstFrameMs).toBe(48);
    expect(snap.fps).toBe(4);
    advance(1000);
    expect(monitor.snapshot().worstFrameMs).toBeNull();
  });
});

describe("PerfMonitor: main thread busy", () => {
  it("sums busy time and converts it to ms per second", () => {
    const { monitor, advance } = monitorWithClock();
    monitor.recordBusy(30);
    monitor.recordBusy(20);
    advance(500);
    expect(monitor.snapshot().busyMsPerSec).toBe(100); // 50ms in 0.5s → 100 ms/s
  });
});

describe("percentile", () => {
  it("nearest-rank method", () => {
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
    expect(percentile([10, 20, 30, 40], 95)).toBe(40);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 95)).toBeNull();
  });
});

describe("PerfMonitor: coalesced / dropped", () => {
  it("reports per-second rates and resets each window", () => {
    let t = 0;
    const m = new PerfMonitor(() => t);
    m.recordCoalesced(3);
    m.recordCoalesced(2);
    m.recordInvalid();
    m.recordOutOfOrder(4);
    t = 500;
    const s = m.snapshot();
    expect([s.coalescedPerSec, s.invalidPerSec, s.outOfOrderPerSec]).toEqual([10, 2, 8]);
    t = 1500;
    expect(m.snapshot().coalescedPerSec).toBe(0);
  });
});
