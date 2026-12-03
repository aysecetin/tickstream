import type { Tick } from "./types";

/** Frame scheduler; requestAnimationFrame in the browser, manual frames in tests. */
export interface FrameScheduler {
  request(callback: () => void): number;
  cancel(id: number): void;
}

export const rafScheduler: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

/**
 * Collects incoming ticks and hands them over at most ONCE PER FRAME.
 *
 * 1. Coalescing: if the same coin updates several times within one frame,
 *    only the latest is kept. The screen can't show the intermediate values anyway.
 * 2. Batching: the first push of a frame schedules one rAF; right before the browser
 *    paints, everything collected is handed to `onFlush` in one go.
 *
 * Trade-off: coalesced intermediate values are NEVER displayed. That's right for
 * a "latest price" watchlist, wrong for a trade-by-trade history view.
 */
export class TickBuffer {
  private readonly onFlush: (ticks: Tick[]) => void;
  private readonly scheduler: FrameScheduler;
  private pending = new Map<string, Tick>();
  private frameId: number | null = null;
  private coalesced = 0;

  constructor(onFlush: (ticks: Tick[]) => void, scheduler: FrameScheduler = rafScheduler) {
    this.onFlush = onFlush;
    this.scheduler = scheduler;
  }

  /** Ticks waiting for the next frame. */
  get size(): number {
    return this.pending.size;
  }

  push(tick: Tick): void {
    if (this.pending.has(tick.productId)) this.coalesced++;
    this.pending.set(tick.productId, tick); // overwrite: only the latest value matters
    if (this.frameId === null) {
      this.frameId = this.scheduler.request(() => this.flush());
    }
  }

  /** Called by the scheduler on each frame; public so it can be flushed early if needed. */
  flush(): void {
    this.frameId = null;
    if (this.pending.size === 0) return;
    const ticks = [...this.pending.values()];
    // Clear BEFORE calling onFlush: if onFlush throws, the buffer isn't stuck,
    // and the next push schedules a new frame.
    this.pending = new Map();
    this.onFlush(ticks);
  }

  /** Number of overwritten (never displayed) ticks since the last call. */
  takeCoalescedCount(): number {
    const n = this.coalesced;
    this.coalesced = 0;
    return n;
  }

  /** On source change / unmount: drops queued data and cancels the scheduled frame. */
  dispose(): void {
    if (this.frameId !== null) this.scheduler.cancel(this.frameId);
    this.frameId = null;
    this.pending = new Map();
  }
}
