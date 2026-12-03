"use client";

import { PerfMonitor, type PerfSnapshot } from "./monitor";

/** Single monitor instance for the app. */
export const perf = new PerfMonitor();

/*
 * ─── Latency end point: "right after the paint of the frame where the value became visible" ───
 *
 * Every frame, the frame loop's rAF posts a MessageChannel message. That message is a new
 * task, so it runs AFTER the browser finishes this frame's style/layout/paint work.
 * That's where we stop the clock, so the browser's paint cost is part of the latency.
 *
 * Which frame does a commit become visible in?
 *  - Commit inside a rAF callback (optimized path, `runInFrame`) → THIS frame's paint.
 *  - Commit in an ordinary task between frames (naive path, WebSocket message) → the NEXT frame's paint.
 *
 * The first version used "the first rAF after the commit" as the end point. For a commit
 * already inside rAF, that rAF falls on the next frame, adding ~16.7 ms of error to the
 * optimized version. The rule below measures both paths the same way.
 */
let frameLoopRunning = false;
let committingInFrame = false;
/** Commits that will be visible in this frame's paint. */
let thisFrame: number[] = [];
/** Commits made between frames: they'll be visible in the next frame. */
let nextFrame: number[] = [];

const afterPaint = typeof window !== "undefined" ? new MessageChannel() : null;
if (afterPaint) {
  afterPaint.port1.onmessage = () => {
    const paintedAt = performance.now();
    for (const receivedAt of thisFrame) perf.recordLatency(paintedAt - receivedAt);
    thisFrame = [];
  };
}

/** Called from a row's layout effect: this value has just been written to the DOM. */
export function markDisplayed(receivedAt: number): void {
  if (!frameLoopRunning) return; // panel isn't open: nothing to measure, don't grow memory
  (committingInFrame ? thisFrame : nextFrame).push(receivedAt);
}

/**
 * Measures main-thread time spent by `work` INCLUDING the React render it triggers.
 *
 * React 19 renders updates that come from outside (WebSocket, rAF) in a microtask
 * right after the current code finishes. Microtasks run in FIFO order; the microtask
 * we queue AFTER `work` therefore runs after React's render + commit (incl. layout
 * effects). That's where we stop the clock. Verified empirically for both the
 * WebSocket path and the rAF path.
 * Not included: the browser's own style/layout/paint work.
 */
export function measureBusy(work: () => void): void {
  const start = performance.now();
  work();
  queueMicrotask(() => perf.recordBusy(performance.now() - start));
}

/**
 * For work done inside a rAF callback: marks that the commits it triggers will be
 * visible in THIS frame's paint, and measures its main-thread cost.
 * The flag is cleared in a microtask that runs after React's commit.
 */
export function runInFrame(work: () => void): void {
  committingInFrame = true;
  measureBusy(work);
  queueMicrotask(() => {
    committingInFrame = false;
  });
}

/** FPS + frame boundaries. Returns a stop function. */
export function startFrameCounter(): () => void {
  let id = 0;
  frameLoopRunning = true;
  let lastFrameAt: number | null = null;
  const loop = (frameTime: number) => {
    perf.recordFrame(lastFrameAt === null ? undefined : frameTime - lastFrameAt);
    lastFrameAt = frameTime;
    // Commits made between frames become visible in this frame's paint.
    if (nextFrame.length > 0) {
      thisFrame.push(...nextFrame);
      nextFrame = [];
    }
    afterPaint?.port2.postMessage(null); // stop the clock once this frame is painted
    id = requestAnimationFrame(loop);
  };
  id = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(id);
    frameLoopRunning = false;
    thisFrame = [];
    nextFrame = [];
  };
}

/**
 * Last N snapshots; readable from the console as `window.__tickstreamPerf`.
 * Measurements for the README are taken from here so the numbers are reproducible.
 */
const HISTORY_LIMIT = 120;
export const perfHistory: PerfSnapshot[] = [];

export function takeSnapshot(): PerfSnapshot {
  const snap = perf.snapshot();
  perfHistory.push(snap);
  if (perfHistory.length > HISTORY_LIMIT) perfHistory.shift();
  return snap;
}

declare global {
  interface Window {
    __tickstreamPerf?: { history: readonly PerfSnapshot[] };
  }
}

if (typeof window !== "undefined") {
  window.__tickstreamPerf = { history: perfHistory };
}
