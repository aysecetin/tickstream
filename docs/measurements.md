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

## Baseline: naive version (commit `perf: instrumentation + naive baseline`)

One store update per message; the whole table subscribes to `rows` → every message re-renders all 20 rows.

| Source | msg/s | Latency avg | p95 | max | FPS | Row renders/s | Renders/message |
|---|---:|---:|---:|---:|---:|---:|---:|
| Simulator 100 | 100 | 8.5 ms | 14.6 ms | 16.0 ms | 60 | 2,000 | 20 |
| Simulator 500 | 500 | 9.5 ms | 16.8 ms | 17.3 ms | 60 | 9,996 | 20 |
| Simulator 1000 | 1000 | 8.7 ms | 15.5 ms | 17.9 ms | 60 | 19,994 | 20 |
| Coinbase (live) | 95 (24–256) | 7.9 ms | 14.7 ms | 16.3 ms | 60 | 1,904 | 20 |

### Observations

- **Renders/message is exactly 20** in every case: the prediction holds; one coin
  changes but all 20 rows re-render.
- **Yet on this machine (M2) FPS and latency don't degrade.** 20 rows is a small table;
  the M2 handles ~20k row renders per second within the frame budget.
  An average latency of ~8 ms ≈ half a frame (16.7 ms / 2): the message renders immediately and
  waits for the next frame.
- Coinbase traffic is **bursty**: in the same 5 seconds, per-second message counts ranged
  from 24 to 256. Average rate tells you little; you have to design for the bursts.
