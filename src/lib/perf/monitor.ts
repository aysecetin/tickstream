/**
 * Performance counters. Deliberately kept OUTSIDE React state:
 * if counters lived in state, every increment would cause a render and the
 * act of measuring would distort what we measure. The panel reads a
 * snapshot once per second.
 */
export interface PerfSnapshot {
  /** Length of the window this snapshot covers (ms). */
  windowMs: number;
  msgPerSec: number;
  fps: number;
  rowRendersPerSec: number;
  /**
   * Longest gap between two consecutive frames in the window (ms). Averages hide one-off
   * stalls (e.g. a 900 KB snapshot); this doesn't. ~16.7 ms at 60 Hz; > 50 ms is visible jank.
   */
  worstFrameMs: number | null;
  /** Order book panel renders per second (only when the visible ladder changed). */
  bookRendersPerSec: number;
  /**
   * Main-thread time spent on our JS + React render/commit (ms per second).
   * Excludes the browser's own style/layout/paint work.
   */
  busyMsPerSec: number;
  /** Ticks overwritten in the buffer by a newer one in the same frame (never drawn, by design). */
  coalescedPerSec: number;
  /** Messages that failed validation and were dropped. */
  invalidPerSec: number;
  /** Ticks older than the row on screen, dropped (e.g. stragglers around a reconnect). */
  outOfOrderPerSec: number;
  /** Row renders ÷ messages. Naive ≈ row count; ideal ≤ 1. */
  rendersPerMessage: number | null;
  latencyAvgMs: number | null;
  latencyP95Ms: number | null;
  latencyMaxMs: number | null;
  latencySamples: number;
}

/** Memory cap per window: even at 1000 msg/s, 1s worth of samples fits. */
const MAX_LATENCY_SAMPLES = 5000;

/** Nearest-rank percentile; `sorted` must be sorted ascending. */
export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

export class PerfMonitor {
  private readonly now: () => number;
  private windowStart: number;
  private messages = 0;
  private frames = 0;
  private rowRenders = 0;
  private bookRenders = 0;
  private worstFrame = 0;
  private busyMs = 0;
  private coalesced = 0;
  private invalid = 0;
  private outOfOrder = 0;
  private latencies: number[] = [];

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
    this.windowStart = now();
  }

  recordMessage(): void {
    this.messages++;
  }

  /** @param gapMs time since the previous frame, if known */
  recordFrame(gapMs?: number): void {
    this.frames++;
    if (gapMs !== undefined && gapMs > this.worstFrame) this.worstFrame = gapMs;
  }

  recordRowRender(): void {
    this.rowRenders++;
  }

  recordBookRender(): void {
    this.bookRenders++;
  }

  recordCoalesced(n: number): void {
    this.coalesced += n;
  }

  recordInvalid(): void {
    this.invalid++;
  }

  recordOutOfOrder(n: number): void {
    this.outOfOrder += n;
  }

  recordBusy(ms: number): void {
    this.busyMs += ms;
  }

  recordLatency(ms: number): void {
    if (this.latencies.length < MAX_LATENCY_SAMPLES) this.latencies.push(ms);
  }

  /** Computes metrics for the window since the last snapshot and starts a new window. */
  snapshot(): PerfSnapshot {
    const now = this.now();
    const windowMs = Math.max(1, now - this.windowStart);
    const perSec = (n: number) => (n * 1000) / windowMs;

    const sorted = [...this.latencies].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);

    const snap: PerfSnapshot = {
      windowMs,
      msgPerSec: perSec(this.messages),
      fps: perSec(this.frames),
      rowRendersPerSec: perSec(this.rowRenders),
      bookRendersPerSec: perSec(this.bookRenders),
      worstFrameMs: this.worstFrame > 0 ? this.worstFrame : null,
      busyMsPerSec: perSec(this.busyMs),
      coalescedPerSec: perSec(this.coalesced),
      invalidPerSec: perSec(this.invalid),
      outOfOrderPerSec: perSec(this.outOfOrder),
      rendersPerMessage: this.messages > 0 ? this.rowRenders / this.messages : null,
      latencyAvgMs: sorted.length > 0 ? sum / sorted.length : null,
      latencyP95Ms: percentile(sorted, 95),
      latencyMaxMs: sorted.at(-1) ?? null,
      latencySamples: sorted.length,
    };

    this.windowStart = now;
    this.messages = 0;
    this.frames = 0;
    this.rowRenders = 0;
    this.bookRenders = 0;
    this.worstFrame = 0;
    this.busyMs = 0;
    this.coalesced = 0;
    this.invalid = 0;
    this.outOfOrder = 0;
    this.latencies = [];
    return snap;
  }
}
