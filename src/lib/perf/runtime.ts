"use client";

import { PerfMonitor, type PerfSnapshot } from "./monitor";

/** Single monitor instance for the app. */
export const perf = new PerfMonitor();

/**
 * Latency end point: a value is "on screen" on the next frame after it's committed to the DOM.
 * rAF runs right before the browser paints, so (rAF time − receivedAt)
 * ≈ "data arrived → visible in this frame". One rAF records every row
 * that landed in that frame together.
 */
let pendingReceivedAt: number[] = [];
let flushScheduled = false;

function flushDisplayed(): void {
  const frameTime = performance.now();
  for (const receivedAt of pendingReceivedAt) perf.recordLatency(frameTime - receivedAt);
  pendingReceivedAt = [];
  flushScheduled = false;
}

export function markDisplayed(receivedAt: number): void {
  pendingReceivedAt.push(receivedAt);
  if (!flushScheduled) {
    flushScheduled = true;
    requestAnimationFrame(flushDisplayed);
  }
}

/**
 * Measures main-thread time spent by `work` INCLUDING the React render it triggers.
 *
 * React 19 renders updates that come from outside (WebSocket, rAF) in a microtask
 * right after the current code finishes. Microtasks run in FIFO order; the microtask
 * we queue AFTER `work` therefore runs after React's render + commit (incl. layout
 * effects). That's where we stop the clock.
 * Not included: the browser's own style/layout/paint work.
 */
export function measureBusy(work: () => void): void {
  const start = performance.now();
  work();
  queueMicrotask(() => perf.recordBusy(performance.now() - start));
}

/** FPS: counts every frame. Returns a stop function. */
export function startFrameCounter(): () => void {
  let id = 0;
  const loop = () => {
    perf.recordFrame();
    id = requestAnimationFrame(loop);
  };
  id = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(id);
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
