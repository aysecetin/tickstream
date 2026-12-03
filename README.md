# Tickstream

**Live demo: [tickstream-azure.vercel.app](https://tickstream-azure.vercel.app)**. Try the simulator at
1000 msg/s, then press **Drop connection** to watch it reconnect.

A real-time crypto watchlist that stays smooth under a firehose of price updates.
It streams 20 pairs from the Coinbase Exchange WebSocket feed, and ships a simulator that pushes
10–1000 updates per second so the rendering pipeline can be stress-tested and **measured**.

The project was built in two passes on purpose: first a **naive** version (re-render on every
message, tagged [`naive-baseline`](https://github.com/aysecetin/tickstream/tree/naive-baseline)), measured; then an **optimized**
version, measured the same way.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Zustand · Vitest

## Results

**1000 msg/s on a 6× CPU slowdown** (Chrome DevTools throttling, approximates a low-end phone):

| | Naive | Optimized |
|---|---:|---:|
| FPS | 8.5–10.2 | **32.6–52.9** |
| Latency (avg) | 430 ms | **38–85 ms** |
| Main thread spent in JS + React | 652–750 ms/s | **60–85 ms/s** |
| Messages actually processed per second | 574–666 | **996–1000** |
| Row renders per incoming message | 20 | **0.3–0.5** |

Ranges are across separate runs; at 6× slowdown, run-to-run variance is large, and the
optimized build's *worst* run still beats the naive build's *best* on every metric.

**On a fast machine (MacBook Air M2, 1×)** both versions hold 60 FPS and ~11 ms latency, but at
1000 msg/s the naive version burns **137 ms/s** of main thread vs **23 ms/s** (6× less) and
**20,000** row renders/s vs **676** (30× less). FPS alone hides that cost; see
[post-mortem](#post-mortem).

Full method, raw numbers and caveats: [`docs/measurements.md`](docs/measurements.md).

## Features

- **Live watchlist:** price, 24h change %, 24h volume (USD) for 20 pairs; rows flash green/red on price changes.
- **Simulator** with a 10–1000 msg/s rate slider; switch between Coinbase and simulator at runtime.
- **Auto-reconnect** with exponential backoff + jitter, a silent-connection watchdog and resubscription;
  the status badge shows a live countdown, and a **Drop connection** button demos recovery.
- **Performance panel:** messages/s, latency (avg / p95 / max), FPS, main-thread JS %, row renders/s,
  renders per message. Snapshots are also exposed as `window.__tickstreamPerf.history`.

## Architecture

```mermaid
flowchart LR
    subgraph Sources["TickSource (interface)"]
        WS["ReconnectingSocket<br/>backoff · jitter · watchdog"] --> CB["CoinbaseFeed<br/>subscribe · parseFeedMessage"]
        SIM["SimulatorFeed<br/>10–1000 msg/s<br/>one task per message"]
    end
    CB -- Tick --> BUF
    SIM -- Tick --> BUF
    BUF["TickBuffer<br/>Map: coin → latest<br/>coalesce"] -- "rAF: ≤ 1 flush / frame" --> STORE["Zustand store<br/>applyTicks (one set)"]
    STORE -- "s.rows[id]" --> ROW["Row × 20<br/>memo + per-row selector"]
    ROW --> DOM[(DOM)]
```

1. **Sources** turn raw input into one typed `Tick`. The UI only knows the `TickSource` interface
   (`start`, `stop`, optional `simulateDrop` / `retryNow`), not where data comes from.
2. **`TickBuffer`** keeps only the latest tick per coin and schedules one `requestAnimationFrame`.
3. Right before the browser paints, the buffer hands the batch to **`applyTicks`**, which updates the
   store **once**. Unchanged rows keep their object identity.
4. Each **`Row`** subscribes only to `rows[productId]`; Zustand skips rows whose reference didn't change.
   The table itself subscribes to nothing and never re-renders.

```
src/
├── lib/
│   ├── feed/   types · parse · coinbase · simulator · tick-buffer · products · source
│   ├── net/    backoff · reconnecting-socket          (no React, no Coinbase knowledge)
│   ├── perf/   monitor (pure counters) · runtime (rAF / paint hooks)
│   └── format.ts                                     (cached Intl formatters)
├── store/      ticker-store                           (Zustand + pure applyTick)
├── hooks/      useTickSource                          (wires source → buffer → store)
└── components/ Dashboard · Watchlist · PerfPanel · ConnectionBadge · SourceControls
```

## Design decisions

Each entry: **what**, **why**, and **what it costs**.

### 1. Parse at the boundary, never throw
`parseFeedMessage(raw, receivedAt)` is a pure function returning a discriminated union
(`tick | subscriptions | error | ignored | invalid`). Coinbase sends numbers as strings; empty strings
are rejected explicitly because `Number("") === 0` would show a missing price as $0.
- **Why:** nothing downstream has to defend against bad data; at 1000 msg/s one malformed frame must
  not take the stream down. An exhaustive `switch` with `never` makes a new message kind a compile error.
- **Cost:** none to speak of; a bit of validation code.

### 2. Coalesce + batch with `requestAnimationFrame`
Messages go into a `Map<productId, Tick>`; the first push of a frame schedules a single rAF that flushes
everything at once.
- **Why:** the screen can show at most ~60 states per second. Rendering intermediate values no one can
  see is pure waste. Store updates are bounded by frames, not by message rate.
- **Cost:** **coalesced intermediate values are never displayed.** Right for a "latest price" watchlist;
  wrong for a trade tape or order history, where every event matters. A value can also wait up to one
  frame in the buffer (measured: no net latency loss, because rendering inside rAF makes the same frame's paint).

### 3. Per-row subscriptions + structural sharing
`applyTicks` copies the `rows` map once and replaces only changed entries; each memoized `Row` selects
`s.rows[id]`.
- **Why:** turns "one message re-renders 20 rows" into "one changed coin re-renders one row".
- **Cost:** 20 store subscriptions instead of 1 (negligible); relies on immutability discipline,
  which is covered by tests (`applyTicks` keeps untouched rows' identity).

### 4. A simulator that doesn't flatter the naive version
Each simulated message is dispatched in **its own task** via `MessageChannel`, like a real WebSocket
message, and is time-stamped when generated, not when handled.
- **Why:** React 18+ batches updates made in the same task. A simulator that fired 10 updates in one loop
  would let React merge them and hide the naive version's cost. Stamping at generation time means
  time spent waiting in a congested task queue shows up in latency. `setInterval` can't reach 1000/s
  (≥ 4 ms clamp), so a 10 ms pump emits `elapsed × rate` messages and carries the fractional remainder.
- **Cost:** a 250 ms catch-up cap drops messages when the main thread is starved (documented in results:
  the naive build only got 574–666 of 1000 msg/s through).

### 5. Reconnection as a separate, testable state machine
`ReconnectingSocket` knows nothing about Coinbase or React.
- **Exponential backoff with *equal* jitter:** wait ∈ [ceiling/2, ceiling], ceiling = 500 ms × 2ⁿ capped
  at 30 s. Jitter spreads clients after an outage (no thundering herd); "equal" rather than "full" jitter
  guarantees the wait keeps growing instead of occasionally retrying at ~0 ms.
- **The attempt counter resets on the first *message*, not on `open`.** A server that accepts and
  immediately closes would otherwise trap clients in a fast retry loop. (Verified with a mutation test:
  moving the reset to `open` breaks exactly that test.)
- **Watchdog:** no message for 10 s → treat the socket as dead and reconnect. Catches half-open TCP
  connections that never fire `onclose`. It records the last message time and checks once a second
  instead of resetting a timer on every message.
- **Resubscribe** on every reconnect; **ignore late events** from discarded sockets; close a socket that
  is still `CONNECTING` only once it opens (avoids the browser warning); skip the wait on the `online` event.

### 6. Measure outside React
Counters live in a plain object (`PerfMonitor`); the panel reads a snapshot once per second.
- **Why:** if counters were React state, measuring renders would cause renders.

## How it's measured

- **Latency:** *data available* → *right after the paint of the frame where the value became visible*.
  The frame loop posts a `MessageChannel` task from rAF; it runs after that frame's style/layout/paint.
- **Main thread (JS):** from the store update until React's commit finishes. React 19 renders
  externally triggered updates in a microtask; a microtask queued after the update runs after the commit.
  This ordering was verified empirically on both paths (3,054/3,054 and 198/198 samples).
- Production builds only, tab in the foreground (hidden tabs throttle rAF to ~1/s), 3 s warm-up,
  5 × 1 s samples per rate, builds measured **alternately** in the same session.
- Reproduce: build, `npx next start -p 3001`, open the page, paste [`scripts/measure.js`](scripts/measure.js)
  into the DevTools console.

## Post-mortem

What didn't go as expected, and what it taught.

**1. The naive version "worked" on a fast laptop.**
At 1000 msg/s the naive build held 60 FPS on an M2. The prediction (20 renders per message) was exactly
right, but FPS and latency didn't show it. Adding a main-thread metric revealed 14–23% of every second
(depending on the session) spent on pointless renders; a 6× CPU slowdown turned that into 8.5–10.2 FPS
and 430 ms average latency at 1000 msg/s.
*Lesson: FPS is a lagging, noisy indicator. Measure the work, and state the environment;
"it's fast" means nothing without a device.*

**2. Our first measurement said the optimization made latency worse.**
Optimized latency read 25 ms vs 9 ms naive. The bug was in the instrument: the end point was "first rAF
after commit", but the optimized build commits *inside* rAF, so the next rAF is a whole frame later.
After redefining the end point as "after this frame's paint" (applied identically to both builds),
optimized latency was ~11 ms.
*Lesson: when a result contradicts the mechanism, suspect the measurement before the code.*

**3. Two more instrument bugs.** Latency samples were deduplicated by timestamp, but the simulator
stamps a whole pump with one time, so 1000 messages produced only 799 samples. And the measurement
script waited for a ring buffer's length to grow, which it never does once full, so it hung in the user's
browser.

**4. The same code measured 211–226 ms/s, then 125–149 ms/s an hour later.**
Thermals, power state and background tabs move absolute numbers a lot. The fix was methodological:
only compare builds measured back-to-back, alternating, and report ranges.

**5. Reality differed from assumptions.** Coinbase delivers ~95–160 msg/s, not "tens", and it's
bursty (24–256 msg/s within the same 5 seconds). Design for bursts, not averages.

**6. The remaining bottleneck isn't JavaScript, and the textbook fix backfired at high rates.**
At 6×, the optimized build uses only 6–9% of the main thread for JS yet tops out around 33–53 FPS.
The suspect was paint: the flash animates `background-color`, which repaints every frame. The
textbook fix is to animate only `opacity`, a compositor property. Tried on the
[`perf/opacity-flash`](https://github.com/aysecetin/tickstream/tree/perf/opacity-flash) branch and measured the same way
([details](https://github.com/aysecetin/tickstream/blob/perf/opacity-flash/docs/measurements.md#paint-experiment-opacity-flash)):

| 6× CPU | `background-color` flash | `opacity` flash |
|---|---:|---:|
| 100 msg/s: FPS / avg latency | 30.8–41.2 / 59–93 ms | **57.2–59.8 / 17–26 ms** |
| 1000 msg/s: FPS / avg latency | **20.6–35.6 / 84–130 ms** | 11.3–12.1 / 237–244 ms |

A clear win at 100 msg/s and a clear regression at 1000 msg/s, in both runs. Likely cause (not yet
confirmed with a trace): at 1000 msg/s every coin updates about every frame, so 80 overlay animations
*restart* almost every frame, and each start/end makes the browser set up and tear down a compositor
layer. "Animate only opacity/transform" is a rule about the *running* animation; it says nothing about
how often animations start. The branch was **not merged**: `main` keeps the variant that degrades
gracefully at the high end. Next: a Performance trace, one overlay per row instead of per cell, or
skipping restarts on rows that are already flashing.

**7. At 100 msg/s under 6× slowdown, results were inconclusive** (both builds swing widely). It was always
the first rate measured after page load; the script now waits an extra 5 s before starting.

## Running locally

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 67 unit tests (Vitest)
npm run typecheck && npm run lint
npm run build && npm start
```

## Tests

67 tests across 7 files, all pure TypeScript, no browser or network needed:

| Area | What's covered |
|---|---|
| `parse` | valid ticker, `Number("")` trap, malformed JSON, binary frames, error/subscription messages |
| `tick-buffer` | one flush per frame, coalescing, no idle frames, `dispose`, recovery when `onFlush` throws |
| `backoff` | doubling, equal-jitter bounds, 30 s cap, overflow on huge attempts, spread across clients |
| `reconnecting-socket` | reconnect + resubscribe, growing waits, reset-on-first-message, stale-event isolation, watchdog, `stop` while waiting / while connecting |
| `simulator` | rate accuracy 10–1000/s, fractional carry, background catch-up cap, queue wait included in latency |
| `ticker-store` | direction/flash logic, immutability, single notification per batch, untouched rows keep identity |
| `perf/monitor` | per-second rates, avg/p95/max, window reset, memory cap |

Timers are faked (`vi.useFakeTimers`) and `WebSocket` is replaced by an in-memory fake, so a 30 s
backoff test runs in milliseconds.

## Limitations & next steps

- **Paint cost** of the flash animation: neither variant is best at every rate (see post-mortem #6).
- **Coinbase latency** is measured from `onmessage`; network and browser-internal queueing aren't visible.
  The before/after comparison therefore uses the simulator.
- **20 rows** don't need virtualization; thousands would (render only visible rows).
- At much higher rates, **parsing could move to a Web Worker** so the main thread only renders.
- Coinbase's `heartbeat` channel could replace the generic 10 s watchdog with a tighter liveness signal.
