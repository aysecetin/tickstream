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
  (Confirmed and fixed: see "Paint experiment: opacity flash" below.)

## Paint experiment: opacity flash

**Hypothesis.** At 6× the optimized build uses only ~6–9% of the main thread for JS but stays well
below 60 FPS, so the rest is the browser's own work. Suspect: the flash animates `background-color`
on the `<tr>`, a paint property, so every frame of a running flash repaints the row.

**First attempt** (per-cell overlay, superseded by the follow-up below). The color no longer animates. Each cell gets a `::after`
overlay (`position: absolute; inset: 0`) with a fixed up/down color, and only its `opacity` animates
(1 → 0, 600 ms). `opacity` is a compositor property: the overlay is painted once and the GPU fades it.
The a↔b keyframe-parity restart trick and `prefers-reduced-motion` are kept. Visually identical. No
`will-change` (it would keep 80 layers alive permanently).

**Method.** Same session, same Brave tab setup, 6× CPU, alternating builds: `main` (de8b7b1,
`background-color` flash) on :3004, opacity build on :3003. Order: 3004, 3003, 3004, 3003.
One 3004 run was discarded: during its 500 msg/s window the tab was hidden (FPS 0, 0 renders,
only 126 msg/s delivered).

| Rate | Flash | FPS | Latency avg | p95 | Main thread (JS) | Delivered msg/s |
|---|---|---:|---:|---:|---:|---:|
| 100 | background-color | 30.8–41.2 | 59–93 ms | 85–161 ms | 45–51 ms/s | 99–101 |
| 100 | **opacity** | **57.2–59.8** | **17–26 ms** | **24–44 ms** | 73–93 ms/s | 100 |
| 500 | background-color | 13.3–36.7 | 72–192 ms | 102–246 ms | 31–53 ms/s | 497 |
| 500 | **opacity** | **31.8–44.9** | **61–86 ms** | **85–109 ms** | 57–62 ms/s | 491 |
| 1000 | **background-color** | **20.6–35.6** | **84–130 ms** | **138–171 ms** | 46–75 ms/s | 975–1029 |
| 1000 | opacity | 11.3–12.1 | 237–244 ms | 271–311 ms | 36–44 ms/s | 999–1022 |

(Two runs per build. Delivered > 1000 is 1-second window jitter.)

**Result (first attempt): the hypothesis holds only partly. The opacity flash wins at low/medium rates and loses
badly at 1000 msg/s, in both runs.**

- **100 msg/s:** clear win. Opacity runs at ~60 FPS even at 6×; latency drops 3–4×. Its *worst*
  run beats the background-color *best* run on FPS and latency. (Earlier, 100 msg/s looked
  inconclusive at 6×. That was probably the paint cost, not load noise.)
- **500 msg/s:** better in both runs (FPS 32–45 vs 13–37, latency lower), but the FPS ranges
  overlap, so it's a likely win, not a proven one.
- **1000 msg/s:** clear **regression**. Opacity drops to ~11–12 FPS and ~240 ms latency; the
  background-color build stays at 21–36 FPS. Both runs agree, and JS is *lower* (36–44 ms/s), so
  the extra cost is inside the browser, not in our code.
- JS ms/s is higher for opacity at 100 msg/s because it runs ~2× as many frames: more rAF flushes,
  each with fixed overhead. Renders per second are the same.

**Likely cause of the 1000 msg/s regression (hypothesis, not yet verified with a trace).** At
1000 msg/s every coin updates about every frame, so the a↔b class flips and the animation
*restarts* on almost every frame, on 80 overlays (20 rows × 4 cells). An opacity animation is cheap
while it *runs*, but each start needs the browser to create a composited layer for the overlay,
rasterize it and hand the animation to the compositor; each end tears it down. When flashes rarely
overlap, that one-time cost is far smaller than repainting on every frame. When nearly every
overlay restarts every frame, the browser pays layer setup over and over, and that ends up costing
more than simply repainting a few rows. Ways to check / fix: a Performance trace comparing
Paint vs. Layerize/Commit time; one overlay per row instead of per cell (20 layers instead of 80);
a permanent `will-change: opacity` (no layer churn, at the cost of always-on layers); or skipping
restarts for rows that are already flashing.

### Follow-up: one overlay per row (shipped)

To test the layer-churn hypothesis, the overlay moved from each cell to the row itself: a single
`::after` on the `<tr>` (`position: relative` on the row makes it the containing block; the
absolutely positioned pseudo-element is out of flow, so it doesn't add a table cell). Same color,
same opacity keyframes, same a↔b restart. The only change: **20 animated layers instead of 80.**

Second session, 6×, three builds alternating twice: background-color (:3004), opacity per cell
(:3003), opacity per row (:3005). Order: 3004, 3003, 3005, 3004, 3003, 3005.

| Rate | Flash | FPS | Latency avg | p95 | Main thread (JS) | Delivered msg/s |
|---|---|---:|---:|---:|---:|---:|
| 100 | background-color | 44.1–48.2 | 46–53 ms | 87–94 ms | 61–65 ms/s | 99–101 |
| 100 | opacity, per cell | 47.5–60.0 | 17–55 ms | 27–88 ms | 83–85 ms/s | 100 |
| 100 | **opacity, per row** | **60.0** | **14 ms** | **19 ms** | 74–75 ms/s | 100 |
| 500 | background-color | 30.9–49.8 | 43–93 ms | 79–139 ms | 58–80 ms/s | 495–510 |
| 500 | opacity, per cell | 26.1–36.9 | 75–108 ms | 101–138 ms | 55–57 ms/s | 494–497 |
| 500 | **opacity, per row** | **59.6–59.8** | **18–20 ms** | **28–31 ms** | 96–99 ms/s | 499–500 |
| 1000 | background-color | 40.9–49.4 | 45–71 ms | 80–115 ms | 84–91 ms/s | 968–1019 |
| 1000 | opacity, per cell | 10.4–18.7 | 140–266 ms | 192–328 ms | 43–46 ms/s | 957–971 |
| 1000 | **opacity, per row** | **59.6–60.0** | **19–27 ms** | **27–42 ms** | 99–101 ms/s | 997–1000 |

- **Per row holds 60 FPS at every rate, at 6×, in both runs** (fpsMin ≥ 58). Its latency
  (14–27 ms avg) is close to the 1× numbers. Its *worst* run beats the other two builds' *best*
  runs on FPS and latency at every rate.
- **Per cell reproduced its regression** in this session (1000 msg/s: 10–19 FPS vs 41–49 for
  background-color), so the first session's result wasn't noise: four runs, same pattern.
- Same visuals, same animation, same restart frequency; only the layer count changed (80 → 20),
  and the result went from worst to best. That strongly supports the hypothesis that the cost
  scales with **how many layers restart per frame**, not with "opacity vs. background-color"
  alone. (Still inferred from FPS, not confirmed with a Performance trace.)
- **The original suspicion is confirmed:** with the paint cost gone, the optimized build no longer
  falls short of 60 FPS at 6×. Paint, not JS, was the remaining bottleneck.
- JS ms/s rises to ~100 for the per-row build because it now draws every frame: more frames →
  more rAF flushes and more row renders (528–643/s at 1000 msg/s vs 147–210 for per cell).
  That's ~10% of the main thread, the cost of *keeping up*, not a regression.

**Takeaway.** "Animate only opacity/transform" is a rule about the *running* animation. It doesn't
account for how often animations start or how many layers they create. Under a high-frequency feed
every update restarts an animation, so the per-start cost × layer count dominates. The first
opacity attempt was slower than the paint-based original at 1000 msg/s; the same idea with 4× fewer
layers was the fastest. That's why we measure instead of assuming.

The per-row version was merged into `main` and is what the live demo runs.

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

## Order book

Production build, Brave (Chromium 158) on the MacBook Air M2, **live Coinbase data**, BTC-USD
selected. Book off (`/?book=0`) and book on (`/`) measured alternately, 2 rounds each, at 1× and
6× CPU ([`scripts/measure-book.js`](../scripts/measure-book.js)): 4 s warm-up, 10 one-second
snapshots, then (book on only) 6 product switches BTC ↔ ETH. For each switch: the worst
`requestAnimationFrame` gap within 1.5 s of the click, and the snapshot's parse + build time.

Live traffic is bursty and differs per run (40–215 msg/s), and "msg/s" with the book on
includes `level2_batch` messages, so main-thread numbers are only roughly comparable.

### Steady state

| | msg/s | FPS (avg) | Worst frame | Main thread (JS) |
|---|---:|---:|---:|---:|
| 1×, book off | 40–94 | 60 ¹ | 17.7–23 ms | 9–12 ms/s |
| 1×, book on | 81–96 | 60 | 17.6–17.7 ms | 38–44 ms/s |
| 6×, book off | 75–113 | 60 | 17.7 ms | 22–24 ms/s |
| 6×, book on | 60–215 | 58.6–60 | 17.7–83.5 ms ² | 96–183 ms/s |

¹ One book-off run averaged 39.5 FPS with a 0 FPS second (min) while its worst frame was 17.7 ms,
the signature of the tab being briefly hidden during the run, not of jank. Excluded.
² The 83.5 ms frame and 183 ms/s come from the run with a 215 msg/s burst.

The book costs ~30 ms/s of main thread at 1× and roughly 4–8× that at 6× (where its share
is also driven by the burstier traffic); frame rate is unaffected at 1× and stays ≥ 58 FPS at 6×.

### Product switch (snapshot ≈ 450 KB ETH / ≈ 890 KB BTC, ~34,000 levels)

| | Parse + build | Worst frame after click |
|---|---:|---:|
| 1×, ETH | 11–18 ms | 17.6–17.7 ms |
| 1×, BTC | 14–24 ms | 17.6–17.7 ms |
| 6×, ETH | 23–53 ms | 32–51 ms |
| 6×, BTC | 41–58 ms | 17.7–83 ms (4 of 6 > 50 ms) |

An earlier run in the built-in browser (Chromium 156, 1×) gave 10–17.5 ms parse + build and
17.5–50 ms worst frames; that pane was later throttled, so it's not in the table.

### Decision at the time: no Web Worker

*Superseded: the book moved to a Web Worker, see [Web Worker: before / after](#web-worker-before--after).*

The plan was to move snapshot parsing to a Web Worker if switches pushed the worst frame
clearly past 50 ms. At 1× they don't drop a single frame. At 6× a BTC switch causes one
66–83 ms frame (4–5 dropped frames) once per click. That is still inside the 100 ms budget
for responding to user input, and it happens only on an explicit user action, not during
streaming. A worker would also have to send ~34,000 levels back, so the saving is less than the
parse time unless the levels are transferred as typed arrays. Not worth the complexity yet;
revisit if a lower-end device shows switches past 100 ms.

## Web Worker: before / after

The order book now lives in a Web Worker (README, decision 8); `?bookWorker=0` builds it on the
main thread, as before. Production build, Playwright's Chromium (headless) on the MacBook Air M2,
**live Coinbase data** (BTC snapshot ~1.0 MB this time), main thread and Worker measured
alternately, 2 rounds each. Per round: 3 s warm-up, then 6 switches ETH ↔ BTC with the same
worst-`requestAnimationFrame`-gap-within-1.5 s method as above, then 5 one-second snapshots on BTC.
CPU slowdown via CDP `Emulation.setCPUThrottlingRate`.

| | Worst frame, switch to BTC | Snapshot parse + build | Book main-thread cost on BTC |
|---|---:|---:|---:|
| 6×, main thread | 50–83 ms | 40–45 ms (main thread) | 45–57 ms/s |
| **6×, Worker** | **17–33 ms** | 6–25 ms (Worker) | **11–15 ms/s** |
| 1×, main thread | 17–33 ms | 10–16 ms (main thread) | 23–35 ms/s |
| **1×, Worker** | **17 ms** | 10–21 ms (Worker) | **12–13 ms/s** |

- At 6×, 4 of 6 Worker switches to BTC took a single frame (17 ms); none of the 6 main-thread ones did.
- "Main-thread cost" is the performance panel's `busyMsPerSec` (ticker + book). With the Worker, the
  book's share is only forwarding socket frames.
- **CDP throttling slows the page's main thread only**: the Worker's 6–25 ms at "6×" is at full
  speed (the 25 ms was a first, unwarmed run). A real slow phone would slow the Worker as well, but
  that time is off the main thread, so frames aren't affected by it.
- The first switch to ETH after page load was 33–100 ms in **both** modes: first-use cost of the
  ETH detail chart, unrelated to the book.

**In CI** (`e2e/perf.spec.ts`), Coinbase is a fake with a BTC book of the real size (34,000 levels,
~860 KB), and Playwright's WebSocket mock delivers that frame through the page's main thread, a
cost real frames don't have. So the test compares both modes in one run instead of using an
absolute limit: the Worker's median worst frame must be at most 0.8× the main thread's. Locally,
3 runs: main thread 66.6–100 ms, Worker 33.3–66.7 ms per switch (medians 83.4 vs 50–50.1 ms, ratio
0.6). On GitHub's runner, 2 runs: main thread 250–350 ms, Worker 150–183 ms (ratio 0.56–0.67).
An earlier absolute "Worker < 100 ms" limit, set from the M2 numbers, failed there for that reason.

## Regression check: detail panel + stale-data handling

Did the detail panel, stale-data labeling, out-of-order drop and new counters cost anything on the
hot path? Simulator, production builds, built-in Chromium 156 (M2, 1×), [`scripts/measure.js`](../scripts/measure.js)
method. **Before** = `d43110e`, **after** = `777b6d8`, measured alternately (before → after → before → after).

| msg/s | Latency avg (before / after) | p95 | FPS | Main thread JS (ms/s) | Row renders/s |
|---:|---|---|---|---|---|
| 100 | 9.2–9.3 / 9.6 ms | 17.0–17.1 / 17.0–17.2 ms | 60 / 60 | 15 / 16 | 97–98 / 96–98 |
| 500 | 9.0–9.6 / 9.4–9.6 ms | 17.2–17.4 / 17.3 ms | 60 / 60 | 19–20 / 21 | 409–412 / 409–415 |
| 1000 | 9.0–9.2 / 9.2–9.5 ms | 17.2–17.3 / 17.4–17.5 ms | 60 / 60 | 22–23 / 22–23 | 671–673 / 672–677 |

No measurable difference; every gap is within run-to-run noise. 6× was not re-run: with no
difference at 1× and only a per-tick timestamp comparison plus counters added to the hot path
(the detail chart and order book are off in simulator mode), it wouldn't change the conclusion.
