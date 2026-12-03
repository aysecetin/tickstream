# Measurements

All numbers are from a **production build** (`next build && next start`) with the tab
visible and in the foreground. Hidden tabs throttle `requestAnimationFrame` to ~1/s,
which makes FPS and latency meaningless.

## Environment

| | |
|---|---|
| Machine | MacBook Air (Mac14,2), Apple M2, 8 cores, 8 GB RAM |
| OS | macOS 26.6.2 |
| Browser | Chromium 156 (Claude desktop app's built-in browser) |
| Display | 60 Hz |

## Method

1. Reload the page (each run starts clean).
2. Choose the source / set the rate, **3 s warm-up** (JIT, first renders).
3. Collect **5 consecutive 1-second snapshots** from `window.__tickstreamPerf.history`.
4. Average them; `max` is the worst value across the 5 seconds.

Latency definition: *data available → first animation frame after the DOM commit*.

- Simulator: "data available" = the moment the message was generated, so time spent
  waiting in the browser task queue **is included**.
- Coinbase: "data available" = when `onmessage` runs; network and browser-internal queueing
  are **not visible**. That's why the comparison is done with the simulator.

## Baseline: naive version

One store update per message; the whole table subscribes to `rows` → every message re-renders all 20 rows.

### 1× CPU (no throttling), built-in browser

Measured with [`scripts/measure.js`](../scripts/measure.js) (simulator) and the same method for Coinbase.

| Source | msg/s | Latency avg | p95 | max | FPS | **Main thread (JS)** | Row renders/s | Renders/message |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Simulator 100 | 100 | 8.5 ms | 14.0 ms | 17.3 ms | 60 | **45 ms/s (4.5%)** | 2,000 | 20 |
| Simulator 500 | 500 | 8.8 ms | 14.2 ms | 19.0 ms | 60 | **131 ms/s (13%)** | 9,999 | 20 |
| Simulator 1000 | 1000 | 9.3 ms | 14.9 ms | 18.7 ms | 60 | **226 ms/s (23%)** | 20,000 | 20 |
| Coinbase (live) | 95 (24–256) | 7.9 ms | 14.7 ms | 16.3 ms | 60 | — ¹ | 1,904 | 20 |

¹ The Coinbase run was taken before the main-thread metric existed.

**Repeatability:** the main-thread metric was consistent across two runs
(1st run: 38 / 119 / 211 ms/s). The first run had momentary FPS dips at 100 and 500 msg/s
(min 45 and 17.6) that didn't reproduce on the second run, attributed to environment noise.
FPS alone is too noisy to tell the story; the main-thread metric is more stable.

### 6× CPU slowdown (Brave, DevTools CPU throttling)

_To be filled in._

### Observations

- **Renders/message is exactly 20** in every case: one coin changes but all 20 rows re-render.
- **FPS hides the cost.** On the M2, FPS stays at 60 even at 1000 msg/s, but the main thread
  spends ~23% of every second on JS + React alone. That's lost headroom (and battery)
  even when the frame budget isn't blown; on a weaker device it becomes dropped frames.
- An average latency of ~8–9 ms ≈ half a frame (16.7 ms / 2): the message renders immediately
  and waits for the next frame.
- Coinbase traffic is **bursty**: in the same 5 seconds, per-second message counts ranged
  from 24 to 256. Average rate tells you little; you have to design for the bursts.

## Measuring the main thread

`measureBusy()` starts a timer before the store update and stops it in a microtask queued
right after. React 19 renders updates that come from outside React (WebSocket, rAF) in a
microtask; microtasks run FIFO, so ours runs after React's render + commit.

This assumption was verified empirically: with a temporary counter, **3,054 / 3,054**
measurements saw the row commits already done inside our microtask (0 exceptions).
The browser's own style/layout/paint time is **not** included.
