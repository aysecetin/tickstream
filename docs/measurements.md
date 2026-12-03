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

1. Two production builds run side by side: **naive** (`git tag naive-baseline` + the final
   measurement code, port 3002) and **optimized** (port 3001). Same machine, same browser.
2. The two builds are measured **alternately** (naive → optimized → naive → optimized). Absolute
   numbers drift between sessions (thermals, power mode, background tabs); comparing only
   back-to-back runs keeps the comparison fair. The tables show the average of 2 alternating runs.
3. For each rate: reload the page, **3 s warm-up**, then **5 consecutive 1-second snapshots** from
   `window.__tickstreamPerf.history` ([`scripts/measure.js`](../scripts/measure.js)).
   `max` is the worst value over the 5 seconds.

### Metric definitions

| Metric | Definition |
|---|---|
| Latency | *data available* → *just after the paint of the frame where the value became visible*. Simulator: "available" = the moment the message was generated, so task-queue wait is included. |
| Main thread (JS) | Time from the store update until React's commit finishes (`measureBusy`), ms per second. The browser's own style/layout/paint is **not** included (latency does include it). |
| Renders/message | Committed row renders ÷ incoming messages. Naive = 20 (row count). |

## Results: 1× CPU (MacBook Air M2, built-in Chromium 156)

| Rate | Build | Main thread (JS) | Row renders/s | Renders/message | Latency avg | p95 | max | FPS |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 100 | naive | 30 ms/s | 2,000 | 20 | 11.1 ms | 18.2 ms | 30.5 ms | 60 |
| 100 | **optimized** | **12 ms/s** | **99** | **0.99** | 10.9 ms | 18.2 ms | 24.0 ms | 60 |
| 500 | naive | 84 ms/s | 9,999 | 20 | 11.3 ms | 18.6 ms | 22.5 ms | 60 |
| 500 | **optimized** | **18 ms/s** | **409** | **0.82** | 10.8 ms | 18.4 ms | 27.2 ms | 60 |
| 1000 | naive | 137 ms/s | 20,021 | 20 | 12.2 ms | 20.5 ms | 48.8 ms | 60 |
| 1000 | **optimized** | **23 ms/s** | **676** | **0.68** | 10.6 ms | 18.3 ms | 24.4 ms | 60 |

Raw runs (main thread, ms/s, 100/500/1000): naive 27/79/149 and 32/89/125; optimized 12/17/21 and 12/19/25.

**On a fast CPU:**

- At 1000 msg/s, main-thread JS drops **~6×** (137 → 23 ms/s), row renders **~30×** (20,000 → 676/s).
- Latency is about one frame in both (~11 ms avg, ~18 ms p95). The optimized path can wait up to one
  extra frame in the buffer, but rendering inside rAF lets it make the same frame's paint, so the
  net effect on latency is neutral. The naive max is worse (48.8 ms).
- **Renders/message drops below 1 as the rate grows** (0.99 → 0.82 → 0.68): coalescing. At 1000 msg/s
  ~16 messages land per frame spread over 20 coins; when the same coin updates more than once within a
  frame, only the last value is drawn. At low rates there's little to coalesce, so the win comes from
  per-row subscriptions (20 → 1 render per message).
- The optimized build's main-thread cost barely grows with rate (12 → 23 ms/s), because rendering is
  bounded by frames (≤ 60/s × changed rows), not by messages.

## Results: 6× CPU slowdown (Brave, Chromium 158)

DevTools → Performance → CPU: **6x slowdown** (approximates a low-end phone). At 6×, run-to-run
variance is large, so **ranges across runs** are shown rather than a single average.

- Naive: 2 runs (one from the earlier naive-only session; FPS, main thread and delivered rate are
  unaffected by the later latency fix, so they're comparable; that run's latency is not shown).
- Optimized: 2 runs.

| Rate | Build | FPS | Main thread (JS) | Delivered msg/s | Latency avg | p95 | Renders/message |
|---|---|---:|---:|---:|---:|---:|---:|
| 1000 | naive | 8.5–10.2 | 652–750 ms/s | **574–666** | 430 ms | 541 ms | 20 |
| 1000 | **optimized** | **32.6–52.9** | **60–85 ms/s** | **996–1000** | **38–85 ms** | **63–120 ms** | 0.3–0.5 |
| 500 | naive | 12.1–19.3 | 528–588 ms/s | 433–497 | 149 ms | 182 ms | 20 |
| 500 | **optimized** | **31.7–50.3** | **66–86 ms/s** | **496–501** | **43–90 ms** | **75–131 ms** | 0.5–0.7 |
| 100 | naive | 17.5–40.8 | 156–159 ms/s | 100–101 | 63 ms | 106 ms | 20 |
| 100 | optimized | 16.6–33.1 | 36–46 ms/s | 98–99 | 85–154 ms | 128–212 ms | 0.8–0.9 |

**On a slow CPU:**

- **At 500 and 1000 msg/s the win holds in every run:** the optimized build's *worst* run beats
  the naive build's *best* run on every metric. At 1000 msg/s: FPS 3–5×, latency 5–11× lower,
  main-thread JS ~10× lower.
- **The naive build can't keep up:** at 1000 msg/s it handles only 574–666 messages per second.
  With a real WebSocket nothing is dropped; messages queue up and latency grows without bound.
  The optimized build processes all of them.
- **100 msg/s is inconclusive at 6×.** Both builds vary widely (naive 17.5–40.8 FPS, optimized
  16.6–33.1). JS cost is consistently 3–4× lower in the optimized build, but FPS/latency don't
  separate. 100 msg/s was always the first rate measured after page load; under 6× slowdown,
  load/hydration/JIT likely spilled into it. `measure.js` now waits an extra 5 s before the first rate.
- **The optimized build doesn't reach 60 FPS at 6× even though JS uses only ~6–9% of the main
  thread.** The remaining cost is the browser's own style/layout/paint. Prime suspect: the flash
  effect animates `background-color`, which forces a repaint every frame while it runs.

## Paint experiment: opacity flash

Done on the [`perf/opacity-flash`](https://github.com/aysecetin/tickstream/tree/perf/opacity-flash) branch (not merged); full write-up in
[that branch's measurements](https://github.com/aysecetin/tickstream/blob/perf/opacity-flash/docs/measurements.md#paint-experiment-opacity-flash).
Summary at 6×: the opacity-only flash wins clearly at 100 msg/s (57–60 FPS vs 31–41; 17–26 ms vs
59–93 ms avg latency), likely wins at 500, and **regresses clearly at 1000 msg/s** (11–12 FPS vs 21–36;
237–244 ms vs 84–130 ms). Suspected cause: animation restarts on ~every frame churn compositor layers.

## Earlier naive-only runs (superseded)

Before the final method existed, the naive build was measured alone. These numbers used an
earlier latency end point (see "Measurement revisions") and are kept for the record only.
At 6× CPU they show the naive version breaking down: 100 msg/s → 17.5 FPS, 94 ms avg latency;
1000 msg/s → 8.5 FPS, 335 ms avg latency, and only 574 of 1000 msg/s delivered.

## Measurement revisions

Mistakes found in our own measurement tooling, and how they were fixed. Each would have
skewed the before/after comparison.

1. **Latency end point penalized the optimized build by one frame.** The first end point was
   "first rAF after the commit". For a commit that already happens *inside* rAF (optimized path),
   a newly requested rAF runs on the *next* frame, adding ~16.7 ms. Symptom: optimized latency
   looked worse (25 ms vs 9 ms). Fix: stop the clock in a `MessageChannel` task posted from the
   frame's rAF, which runs right after that frame's paint; commits inside rAF count toward this
   frame, commits between frames toward the next one. After the fix: 10–11 ms.
2. **Latency samples were deduplicated by `receivedAt`.** The simulator stamps all messages from
   one 10 ms pump with the same time, so two updates to the same coin from one pump counted as one
   sample (799 samples for 1000 messages). Fix: decide "new value" by row object identity.
3. **`measure.js` hung when the history buffer was full.** It waited for `history.length` to grow,
   but the 120-entry ring buffer stops growing once full. Fix: count new entries relative to the
   last seen entry.
4. **Session drift.** The naive build measured 211–226 ms/s main thread in one session and
   125–149 ms/s an hour later, same code. Fix: only compare builds measured alternately in the
   same session.

## Measuring the main thread

`measureBusy()` starts a timer before the store update and stops it in a microtask queued
right after. React 19 renders updates that come from outside React (WebSocket, rAF) in a
microtask; microtasks run FIFO, so ours runs after React's render + commit.

This was verified empirically with a temporary counter on both paths: WebSocket-style task
(**3,054 / 3,054**) and rAF flush (**198 / 198**) measurements saw the row commits already done
inside our microtask. The browser's own style/layout/paint time is **not** included.

## Coinbase (live)

Coinbase traffic is **bursty**: in one 5-second window, per-second message counts ranged
from 24 to 256 (avg ~95). Average rate tells you little; you have to design for the bursts.
For Coinbase, "data available" is when `onmessage` runs, so network and browser-internal
queueing aren't visible; that's why the comparison uses the simulator.
