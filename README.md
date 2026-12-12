# Tickstream

[![CI](https://github.com/aysecetin/tickstream/actions/workflows/ci.yml/badge.svg)](https://github.com/aysecetin/tickstream/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

<a id="en"></a>**[EN](#en) | [TR](#tr)**

**Live demo: [tickstream-azure.vercel.app](https://tickstream-azure.vercel.app)**. Try the simulator at
1000 msg/s, then press **Drop connection** to watch it reconnect.

<a id="screenshots"></a>**Screenshots** (taken from the live site):

| Live Coinbase data: watchlist, chart, alerts, trading | Selected pair: chart (1H to 3M) + order book |
|---|---|
| ![Live view with performance panel, watchlist, BTC chart, alerts and trade ticket](docs/screenshots/live.jpg) | ![ETH detail panel and order book with depth bars and spread](docs/screenshots/book.jpg) |
| **Simulator at 1000 msg/s:** 60 FPS, labeled as simulated; chart and book hide | **Connection lost:** prices dimmed, age shown, reconnecting with backoff |
| ![Simulator at 1000 messages per second](docs/screenshots/simulator.jpg) | ![Stale data notice while reconnecting](docs/screenshots/stale.jpg) |

**Simulated portfolio:** play-money holdings valued at live prices

![Simulated portfolio with ETH and BTC positions and profit and loss](docs/screenshots/portfolio.jpg)

**Trading:** market and limit orders with play money, and every fill in an exportable history

| Limit order waiting for its price | Trade history with realized profit/loss |
|---|---|
| <img src="docs/screenshots/limit.jpg" alt="Trade ticket with an open limit buy and recent orders" width="340"> | ![Trade history table with two buys and a sell, and the Export CSV button](docs/screenshots/history.jpg) |

A real-time crypto market view that stays smooth under a firehose of price updates.
It streams 20 pairs from the Coinbase Exchange WebSocket feed, with a **live order book** and a
**price chart** for the selected pair, and ships a simulator that pushes 10–1000 updates per second
so the rendering pipeline can be stress-tested and **measured**. Everything uses Coinbase's free,
unauthenticated public endpoints.

**Real vs. simulated is always labeled:** simulated prices carry a banner; the order book and chart
only ever show real Coinbase data; when the connection drops, prices dim and show their age.

The project was built in two passes on purpose: first a **naive** version (re-render on every
message, tagged [`naive-baseline`](https://github.com/aysecetin/tickstream/tree/naive-baseline)), measured; then an **optimized**
version, measured the same way.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Zustand · Vitest

## Case study in one screen

| | |
|---|---|
| **Problem** | A market screen gets hundreds of updates per second, in bursts. Re-rendering on every message wastes the main thread long before FPS shows it. |
| **Research** | Built the naive version first and measured it: 20 row renders per message; on a 6× slowed CPU at 1000 msg/s, 8.5–10 FPS and 430 ms latency. Measured Coinbase itself: 24–256 msg/s within 5 s. |
| **Decision** | Coalesce per coin, flush once per frame, per-row subscriptions ([decisions 2–3](#design-decisions)); order book as sorted arrays with binary search and render skipping ([8](#8-order-book-sorted-arrays-level2_batch-skip-invisible-changes)). |
| **Failed experiment** | The textbook "animate only opacity" fix made things *worse* at first (80 layers); one overlay per row (20 layers) was the fastest ([post-mortem #6](#post-mortem)). Four bugs in our own measurement tools were found and fixed along the way. |
| **Measured result** | 6× CPU, 1000 msg/s: **59.6–60 FPS, 19–27 ms latency** vs. 8.5–10.2 FPS / 430 ms naive ([results](#results)). |
| **Limitations** | Honest list [below](#limitations--next-steps): e.g. at 6× a BTC order book switch still costs one 66–83 ms frame. |

## Results

**1000 msg/s on a 6× CPU slowdown** (Chrome DevTools throttling, approximates a low-end phone):

| | Naive | Optimized rendering | **Shipped** (+ compositor-only flash) |
|---|---:|---:|---:|
| FPS | 8.5–10.2 | 32.6–52.9 | **59.6–60.0** |
| Latency (avg) | 430 ms | 38–85 ms | **19–27 ms** |
| Main thread spent in JS + React | 652–750 ms/s | 60–85 ms/s | 99–101 ms/s ¹ |
| Messages actually processed per second | 574–666 | 996–1000 | **997–1000** |
| Row renders per incoming message | 20 | 0.3–0.5 | 0.5–0.6 ¹ |

Ranges are across separate runs; at 6× slowdown, run-to-run variance is large. The optimized
build's *worst* run beats the naive build's *best* on every metric, and the shipped build's worst
run beats the optimized build's best on FPS and latency. The "Shipped" column comes from a later
measurement session (alternating against the optimized build in that same session).

¹ Higher than "Optimized" because the shipped build actually renders ~60 frames per second instead
of ~33–53: more frames means more flushes and more row renders. That's the cost of keeping up.

**On a fast machine (MacBook Air M2, 1×)** both versions hold 60 FPS and ~11 ms latency, but at
1000 msg/s the naive version burns **137 ms/s** of main thread vs **23 ms/s** (6× less) and
**20,000** row renders/s vs **676** (30× less). FPS alone hides that cost; see
[post-mortem](#post-mortem).

**Order book** (live Coinbase, M2): the book is built in a **Web Worker**. Switching to BTC (~1 MB snapshot,
~34,000 levels) at 6× CPU used to stall one 50–83 ms frame per click; with the Worker the worst frame is
**17–33 ms** (mostly no dropped frame), and the main-thread cost of the book while BTC streams fell from
45–57 to **11–15 ms/s** ([decision 8](#8-order-book-sorted-arrays-level2_batch-skip-invisible-changes),
[measurements](docs/measurements.md#web-worker-before--after)).

Full method, raw numbers and caveats: [`docs/measurements.md`](docs/measurements.md).

## Features

- **Live watchlist:** price, 24h change %, 24h volume (USD) for 20 pairs; rows flash green/red on price changes.
- **Instrument selection:** click a row or use ↑/↓/Home/End; the detail panel and order book follow it.
- **Live order book** (top 10 per side) with depth bars, spread in bps, and resync on switch/drop/bad data.
  Real data only, hidden while the simulator runs; `?book=0` turns it off for measurements.
- **Price alerts:** "tell me when BTC goes above / below X" for the selected pair. Alerts for every pair are
  checked once per frame against live prices only (never simulated ones), straight from a store subscription,
  so nothing re-renders until one fires. A fired alert shows an on-page notice (and a browser notification if
  you allow it) and never fires twice. An alert that would fire immediately is refused with an explanation.
  Saved in the browser.
- **Simulated trading:** a market order ticket (buy/sell, in USD or coins, 25/50/75%/Max) that walks the
  live order book to estimate the average fill price, price impact in bps and levels used; validates
  amount, balance, minimum size and book depth; asks for confirmation, then fills against a **play-money**
  account ($10,000, saved in the browser, resettable). Nothing is sent anywhere; it's labeled "Simulated"
  and turns off while the book is syncing, the connection is lost or prices are simulated.
- **Limit orders:** "buy 0.02 BTC if it falls to 49,000". An open order reserves its USD or coins, can be
  cancelled, survives a reload, and fills at its limit price when a **live** price touches it (never a simulated
  or stale one), with an on-page notice and a *limit* tag in the history. A limit that would fill immediately is
  refused. Orders fill only while the page is open: there is no server.
- **Simulated portfolio:** what you bought with play money, valued at live prices: total value and return,
  per-coin quantity, average cost, value and unrealized P&L, realized P&L and cash. Cost basis is tracked with
  the average-cost method; coins bought before it existed show "unknown" cost instead of a guess. Holdings are
  never valued at simulator prices, and last-known values are marked while the connection is down.
- **Trade history + CSV:** every simulated buy and sell (the latest 500) with time, pair, amount, average price,
  total and the profit/loss each sale locked in, filterable by pair. **Export CSV** downloads it as a standard
  comma-separated file (UTC times, plain numbers), built in the browser; nothing is uploaded.
- **Navbar and About:** a sticky bar that jumps between sections on one page (live connections stay up) and a
  short Turkish + English case study: the problem, what was built and the measured before/after.
- **Favorites and sorting:** star a pair to pin it on top; click a column header to sort by pair, price, 24h
  change or USD volume (first click, reversed, off). Both are saved in this browser. A table sorted by a live
  column re-orders at most once a second, and not while the mouse is over the rows, so a row doesn't slide away
  under a click; the arrow keys follow the order on screen.
- **Detail panel** for the selected pair: price, 24h change and a hand-rolled SVG line over a range you pick:
  **1H** (1-minute closes), **24H** (5-minute), **1W** (hourly), **1M** (6-hour) or **3M** (daily), fetched from
  Coinbase REST, which allows browser CORS. Each range is one request of at most 300 candles in a time window,
  with the last point moved by the live ticker. Product or range switches abort the previous request; loading,
  error (retry), empty and simulator states.
- **Stale data is labeled:** when the connection drops with prices on screen, values dim and a notice shows
  how old they are; ticks older than the row on screen are dropped so a reconnect can't mix old and new
  streams; the price history refetches after a reconnect to fill the gap. The performance panel separates
  received, coalesced (never drawn), invalid and out-of-order messages.
- **Simulator** with a 10–1000 msg/s rate slider; switch between Coinbase and simulator at runtime.
- **Auto-reconnect** with exponential backoff + jitter, a silent-connection watchdog and resubscription;
  the status badge shows a live countdown, and a **Drop connection** button demos recovery.
- **Turkish and English:** a TR / EN switch, saved in the browser. Two typed dictionaries, so a missing text is a\n  type error; no i18n library. Numbers and the CSV export are the same in both.\n- **First visit and phones:** a dismissible "How to try it" box, and on one-column screens a fixed **Buy / Sell** bar
  that jumps to the trade panel.
- **Performance panel** (collapsed to one line of messages/s, latency and FPS; click to open): messages/s, latency (avg / p95 / max), FPS, main-thread JS %, row renders/s,
  renders per message. Snapshots are also exposed as `window.__tickstreamPerf.history`.

## Architecture

```mermaid
flowchart TD
    subgraph Sources["TickSource (interface)"]
        WS["ReconnectingSocket<br/>backoff · jitter · watchdog"] --> CB["CoinbaseFeed<br/>subscribe · parseFeedMessage"]
        SIM["SimulatorFeed<br/>10–1000 msg/s<br/>one task per message"]
    end
    CB -- Tick --> BUF
    SIM -- Tick --> BUF
    BUF["TickBuffer<br/>Map: coin → latest<br/>coalesce"] -- "rAF: ≤ 1 flush / frame" --> STORE["Zustand store<br/>applyTicks (one set)"]
    STORE -- "s.rows[id]" --> ROW["Row × 20<br/>memo + per-row selector"]
    ROW --> DOM[(DOM)]
    STORE -- selectedProductId --> SOCK["Book socket (main thread)<br/>level2_batch + heartbeat"]
    SOCK -- "raw frames" --> BF
    subgraph Worker["Web Worker"]
        BF["BookFeed<br/>on a proxy socket"] --> OB["OrderBook<br/>sorted arrays · binary search"]
    end
    OB -- "≤ 1 state / 16 ms<br/>ladder + Float64Arrays (transferred)" --> OBP["OrderBookPanel<br/>rAF, only if visible top changed"]
    REST["Coinbase REST<br/>5-min candles"] --> DP["DetailPanel<br/>SVG line"]
    STORE -- "live price → last point" --> DP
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
│   ├── book/   sorted-levels · order-book · parse-book · book-feed · ladder · book.worker · book-client
│   ├── chart/  candles (REST load, parse, live merge, SVG path)
│   ├── net/    backoff · reconnecting-socket          (no React, no Coinbase knowledge)
│   ├── perf/   monitor (pure counters) · runtime (rAF / paint hooks)
│   └── format.ts · list-nav.ts                       (cached Intl formatters, keyboard nav)
├── store/      ticker-store                           (Zustand + pure applyTick, stale selector)
├── hooks/      useTickSource · useOrderBook · usePriceHistory
└── components/ Dashboard · Watchlist · DetailPanel · AlertsPanel · OrderTicket · OrderBookPanel · …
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

### 7. Flash: one compositor-only overlay per row
The row's `::after` overlay holds the color; only its `opacity` animates. Restarting works by toggling
between two identically defined keyframes (`flash-a` / `flash-b`) on `flashSeq` parity, so no DOM node
is recreated.
- **Why:** no repaint while the animation runs, and only 20 layers to set up when animations restart
  on nearly every frame (see [post-mortem #6](#post-mortem)).
- **Cost:** relies on `position: relative` on a `<tr>` (supported by modern table layout). Under
  `prefers-reduced-motion` the flash is disabled.

### 8. Order book: sorted arrays, `level2_batch`, skip invisible changes
Each side is a sorted array of all levels (~34,000 for BTC), updated with binary search.
- **Why `level2_batch`:** Coinbase's `level2` channel now requires authentication; `level2_batch` is
  public (updates batched every 50 ms) and keeps the demo free and keyless.
- **Why a sorted array:** we show the top 10 but must keep every level, since removing the best price
  exposes the next one. Binary search + splice is simple, cache-friendly and verified against a
  randomized model test and a live consistency test (`npm run test:live`).
- **Render skipping:** the panel renders in rAF only when the *visible* ladder's signature changed,
  not on every update.
- **Resync:** a product switch, a reconnect or a malformed message discards the book and waits for a
  fresh snapshot instead of patching a book that may be wrong.
- **Web Worker:** parsing a ~1 MB BTC snapshot took 40–45 ms of main thread at 6× CPU, one 50–83 ms
  frame per switch. The book now lives in a Worker that parses, builds, applies updates and formats the
  ladder; it posts at most one state per 16 ms: the visible ladder plus the best 1,000 levels per side
  (for the order ticket) as `Float64Array`s, *transferred*, not copied. The **socket stays on the main
  thread** and forwards raw frames: Playwright's WebSocket routing can't see sockets opened inside a
  Worker, so the end-to-end tests could no longer fake Coinbase. The Worker runs the unchanged
  `BookFeed` on a proxy socket, so the reconnect logic and its tests didn't change.
- **Result (live, 6×):** worst frame on a BTC switch 50–83 → **17–33 ms**; book main-thread cost while
  streaming 45–57 → **11–15 ms/s** ([measurements](docs/measurements.md#web-worker-before--after)).
- **Cost:** a ~1 MB string copy per snapshot into the Worker, a second thread, and a fallback path:
  if the Worker can't start, the book is built on the main thread as before (`?bookWorker=0` forces it,
  for measurements).

### 9. Say when data isn't live
- **Stale = connection-level**, not per pair: a quiet pair with no trades for a minute still shows its
  latest price. When the source is reconnecting *and* we had shown live data, prices dim immediately
  and a banner appears after 2 s (the 1 s "Drop connection" demo shouldn't flash a banner).
- **Old and new streams don't mix:** a tick older than the row on screen is dropped and counted.
- **No zero-filled charts:** HTTP errors become an error state with a retry; an empty response says
  "no trades"; after a reconnect the history refetches in the background to fill the gap.
- **Found along the way:** if the `WebSocket` constructor itself throws (e.g. a CSP `SecurityError`),
  no close event ever fires; the app sat on "Connecting…" forever. Now it backs off and retries.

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

**6. The remaining bottleneck wasn't JavaScript, and the textbook fix backfired before it worked.**
At 6×, the optimized build used only 6–9% of the main thread for JS yet topped out around 33–53 FPS.
The suspect was paint: the flash animated `background-color`, which repaints every frame. The
textbook fix is to animate only `opacity`, a compositor property. Developed on the
[`perf/opacity-flash`](https://github.com/aysecetin/tickstream/tree/perf/opacity-flash) branch,
measured three builds alternately in one session
([details](docs/measurements.md#paint-experiment-opacity-flash)):

| 6× CPU, FPS / avg latency | `background-color` | `opacity`, overlay per **cell** (80 layers) | `opacity`, overlay per **row** (20 layers) |
|---|---:|---:|---:|
| 100 msg/s | 44.1–48.2 / 46–53 ms | 47.5–60.0 / 17–55 ms | **60.0 / 14 ms** |
| 1000 msg/s | 40.9–49.4 / 45–71 ms | 10.4–18.7 / 140–266 ms | **59.6–60.0 / 19–27 ms** |

The first opacity attempt (one overlay per cell) was a clear **regression** at 1000 msg/s, reproduced
in 4 runs over 2 sessions. At that rate every coin updates about every frame, so dozens of animations
*restart* each frame, and each start/end makes the browser set up and tear down a compositor layer.
Moving the overlay from the cell to the row (same visuals, same restart frequency, 4× fewer layers)
turned the worst variant into the best: 60 FPS at every rate, even at 6×. That's what ships.
*Lesson: "animate only opacity/transform" is a rule about the* running *animation. It says nothing
about how often animations start or how many layers they create. Under a high-frequency feed, restart
cost × layer count dominates. (Inferred from FPS; not yet confirmed with a Performance trace.)*

**7. At 100 msg/s under 6× slowdown, results were inconclusive** (both builds swing widely). It was always
the first rate measured after page load; the script now waits an extra 5 s before starting.

## Running locally

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 251 unit tests (Vitest)
npm run test:live    # opt-in: order book vs. live Coinbase (network)
npx playwright install chromium   # once
npm run test:e2e     # 18 end-to-end + performance tests (Playwright, production build)
npm run typecheck && npm run lint
npm run build && npm start
```

## Tests

251 tests across 23 files, all pure TypeScript, no browser or network needed:

| Area | What's covered |
|---|---|
| `parse` | valid ticker, `Number("")` trap, malformed JSON, binary frames, error/subscription messages |
| `tick-buffer` | one flush per frame, coalescing, no idle frames, `dispose`, recovery when `onFlush` throws |
| `backoff` | doubling, equal-jitter bounds, 30 s cap, overflow on huge attempts, spread across clients |
| `reconnecting-socket` | connect timeout, constructor throwing, reconnect + resubscribe, growing waits, reset-on-first-message, stale-event isolation, watchdog, `stop` while waiting / while connecting |
| `simulator` | rate accuracy 10–1000/s, fractional carry, background catch-up cap, queue wait included in latency |
| `ticker-store` | direction/flash logic, immutability, single notification per batch, untouched rows keep identity, out-of-order drop, stale selector |
| `book/*` | sorted levels + binary search, snapshot/update/zero-size delete, randomized model check, `level2_batch` parsing, resync on switch / drop / bad message, ladder |
| `trade/limit` | reserved and available funds, placement rules (no immediate fill), crossing the limit, only live changed prices fill, fill once at the limit price, cancel and reset |
| `watchlist/sort` | favorites pinned on top, sorting by each column, pairs without data last, the header click cycle, reading saved preferences |
| `chart/candles` | candle parsing, live last-point merge, SVG path, HTTP loading/error/empty/abort states; every range is one valid Coinbase request (accepted candle size, ≤ 300 candles), its time window, and a live window that slides at the range's own length |
| `trade/fill`, `trade-store` | market fill walk (partial last level, impact, incomplete depth), order validation messages, decimal input parsing, balances after buy/sell, no dust after selling all |
| `trade/portfolio`, `trade-store` | average cost over buys and partial sells, realized P&L, unknown cost stays unknown, no partial total without every price, migration of saved accounts |
| `trade/history`, `trade-store` | CSV rows (UTC times, no float noise, cents), unknown P&L stays "unknown", quoting and formula defusing, file name; per-order realized P&L, unique ids, the 500-order cap |
| `alerts`, `alert-store` | refuse alerts that would fire immediately, touching the target counts, only changed pairs checked, a gap past the target still fires, an alert fires once |
| `StaleNotice`, `list-nav` | 2 s grace period and age, keyboard navigation |
| `perf/monitor` | per-second rates, avg/p95/max, window reset, memory cap |

Timers are faked (`vi.useFakeTimers`) and `WebSocket` is replaced by an in-memory fake, so a 30 s
backoff test runs in milliseconds.

### End-to-end and performance tests

`npm run test:e2e` runs 14 Playwright tests in Chromium against a **production build**. Coinbase is
replaced by a local fake ([`e2e/fake-coinbase.ts`](e2e/fake-coinbase.ts)) that speaks its WebSocket
protocol (ticker, `level2_batch` snapshot, heartbeat) and serves REST candles, so the tests are
deterministic and need no network. A test can drop every socket or refuse new ones.

| Test | What it checks |
|---|---|
| Flows | live prices in all 20 rows; selecting a pair (click and ↓) moves the detail panel and the book; the chart range buttons (1H, 24H, 1W…) refetch candles of the right size and relabel the chart, and the range stays when another pair is picked; a simulated buy fills against the book, lands in the portfolio and survives a reload; a buy then a sell show up in the trade history with the realized loss, export as CSV and survive a reload; favorites stay on top, column headers sort and both survive a reload; a limit order reserves funds, survives a reload, fills when the price reaches it and can be cancelled; an order above the balance is refused; the simulator is labeled and turns off the book and trading; an outage dims prices, shows the stale notice, pauses trading and recovers; **Drop connection** reconnects; the portfolio summary and Buy/Sell fit on a 1440×900 screen, the performance panel opens on click and a 375 px screen doesn't scroll sideways; the how-to box closes for good; on a phone the **Buy / Sell** bar jumps to the trade panel; the interface switches to Turkish (order messages included) and stays that way after a reload; the book is built in the Worker (and on the main thread with `?bookWorker=0`) |
| Performance guard | simulator at 1000 msg/s (book off), read from `window.__tickstreamPerf` like [`scripts/measure.js`](scripts/measure.js): **row renders per message < 1** and **> 900 msg/s processed** (structural, hold on any machine), plus FPS > 30 and p95 latency < 100 ms to catch a collapse |
| Deep book switch | a fake BTC book the size of the real one (34,000 levels, ~860 KB) at 6× CPU, switched to 3 times with the Worker and 3 times on the main thread in the same run: the Worker's median worst frame must be at least 20% lower (measured ~40% lower: 50 vs 83 ms on the M2, 150–167 vs 250–267 ms on GitHub's runner). Compared, not absolute: Playwright's mock delivers the 860 KB frame on the page's main thread, a cost real Coinbase frames don't have |

The guard was checked by breaking it on purpose: making each row subscribe to the whole `rows`
map pushed renders per message from 0.66 to 1.2 and failed the test.

**CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs lint, typecheck, unit tests and the
build on every push and pull request, then the Playwright tests against that build; the HTML report
is kept as an artifact for 7 days.

## Limitations & next steps

- **The layer-churn explanation** (post-mortem #6) is inferred from FPS; a Performance trace comparing
  Paint vs. Layerize/Commit time would confirm it.
- **Coinbase latency** is measured from `onmessage`; network and browser-internal queueing aren't visible.
  The before/after comparison therefore uses the simulator.
- **20 rows** don't need virtualization; thousands would (render only visible rows).
- **Ticker parsing** still runs on the main thread (it's small, and coalescing keeps it cheap); the order
  book moved to a Web Worker ([decision 8](#8-order-book-sorted-arrays-level2_batch-skip-invisible-changes)).
- **CPU throttling in DevTools/CDP slows the page's main thread only**, so the Worker's own times in the
  6× measurements are at full speed. On a real slow phone the Worker is slower too, but off the main thread.
- **Limit orders need the page open.** They're checked in your browser against the live ticker; a price that
  crosses and returns while the tab is closed or offline doesn't fill. A background tab may be checked less often.
- **The CSV is comma-separated.** Google Sheets, Numbers and English-locale Excel open it directly; Excel set to
  a locale with a decimal comma (e.g. Turkish) puts each row in one column: use *Data → From Text/CSV* and pick
  "Comma". A semicolon file would break every other tool instead.
- Coinbase's `heartbeat` channel (already used by the order book socket) could replace the watchlist's
  generic 10 s watchdog with a tighter liveness signal.
- **Two sockets** (ticker + order book) keep the parts independent; one shared socket would halve
  connections at the cost of coupling.

---

<a id="tr"></a>

## Türkçe

**[EN](#en) | [TR](#tr)**

**Canlı demo: [tickstream-azure.vercel.app](https://tickstream-azure.vercel.app)**. Simülatörü 1000 mesaj/sn'ye
çıkarın, sonra **Drop connection** düğmesine basıp yeniden bağlanmasını izleyin.

**Ekran görüntüleri** (canlı siteden):

| Canlı Coinbase verisi: izleme listesi, grafik, alarmlar, alım-satım | Seçili parite: grafik (1H–3M) + emir defteri |
|---|---|
| ![Performans paneli, izleme listesi, BTC grafiği, alarmlar ve emir formuyla canlı görünüm](docs/screenshots/live.jpg) | ![Derinlik çubukları ve spread ile ETH detay paneli ve emir defteri](docs/screenshots/book.jpg) |
| **Simülatör, 1000 mesaj/sn:** 60 FPS, "simüle" diye etiketli; grafik ve defter gizlenir | **Bağlantı koptu:** fiyatlar soluk, verinin yaşı yazıyor, geri çekilmeyle yeniden bağlanıyor |
| ![Saniyede 1000 mesajla simülatör](docs/screenshots/simulator.jpg) | ![Yeniden bağlanırken bayat veri uyarısı](docs/screenshots/stale.jpg) |

**Simüle portföy:** sanal parayla alınanlar canlı fiyatlarla değerlenir

![ETH ve BTC pozisyonları ve kâr/zarar ile simüle portföy](docs/screenshots/portfolio.jpg)

**Alım-satım:** sanal parayla market ve limit emirler; gerçekleşen her emir dışa aktarılabilir geçmişte

| Fiyatını bekleyen limit emir | Gerçekleşen kâr/zarar ile işlem geçmişi |
|---|---|
| <img src="docs/screenshots/limit.jpg" alt="Açık bir limit alım emri ve son emirlerle alım-satım paneli" width="340"> | ![İki alım ve bir satışlı işlem geçmişi tablosu ve Export CSV düğmesi](docs/screenshots/history.jpg) |

Yoğun bir fiyat akışı altında akıcı kalan, gerçek zamanlı bir kripto piyasa ekranı.
Coinbase Exchange WebSocket akışından 20 pariteyi izler; seçili parite için **canlı emir defteri** ve
**fiyat grafiği** gösterir. Saniyede 10–1000 güncelleme üreten bir simülatör içerir; böylece render hattı
zorlanabilir ve **ölçülebilir**. Her şey Coinbase'in ücretsiz, kimlik doğrulama gerektirmeyen herkese açık
uç noktalarını kullanır.

**Gerçek ve simüle veri her zaman etiketlidir:** simüle fiyatların üstünde bir uyarı bandı vardır; emir defteri
ve grafik yalnızca gerçek Coinbase verisi gösterir; bağlantı koptuğunda fiyatlar soluklaşır ve ne kadar eski
oldukları yazar.

Proje bilerek iki aşamada geliştirildi: önce **naif** sürüm (her mesajda yeniden render,
[`naive-baseline`](https://github.com/aysecetin/tickstream/tree/naive-baseline) etiketi) yazılıp ölçüldü;
sonra **optimize** sürüm aynı yöntemle ölçüldü.

**Teknolojiler:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Zustand · Vitest

### Tek ekranda vaka çalışması

| | |
|---|---|
| **Problem** | Bir piyasa ekranına saniyede yüzlerce güncelleme gelir, hem de dalgalar hâlinde. Her mesajda yeniden render etmek, FPS bunu göstermeden çok önce ana iş parçacığını boşa harcar. |
| **Araştırma** | Önce naif sürüm yazılıp ölçüldü: mesaj başına 20 satır render; 6× yavaşlatılmış CPU'da, 1000 mesaj/sn'de 8,5–10 FPS ve 430 ms gecikme. Coinbase'in kendisi de ölçüldü: aynı 5 saniye içinde 24–256 mesaj/sn. |
| **Karar** | Parite başına birleştirme, kare başına tek güncelleme, satır bazlı abonelik ([karar 2–3](#tr-kararlar)); emir defteri için sıralı diziler, ikili arama ve render atlama ([karar 8](#tr-karar-8)). |
| **Başarısız deney** | Ders kitabındaki "yalnızca opacity'yi animasyonla değiştir" çözümü önce durumu *kötüleştirdi* (80 katman); satır başına tek katman (20 katman) en hızlısı oldu ([ders #6](#tr-dersler)). Yol boyunca kendi ölçüm araçlarımızda dört hata bulunup düzeltildi. |
| **Ölçülmüş sonuç** | 6× CPU, 1000 mesaj/sn: **59,6–60 FPS, 19–27 ms gecikme**; naif sürümde 8,5–10,2 FPS / 430 ms ([sonuçlar](#tr-sonuclar)). |
| **Sınırlamalar** | Dürüst liste [aşağıda](#tr-sinirlamalar): örneğin 6×'te BTC emir defterine geçiş hâlâ bir kez 66–83 ms'lik bir kareye mal oluyor. |

<a id="tr-sonuclar"></a>

### Sonuçlar

**6× CPU yavaşlatmada 1000 mesaj/sn** (Chrome DevTools kısıtlaması; düşük seviye bir telefona yaklaşır):

| | Naif | Optimize render | **Yayındaki sürüm** (+ yalnızca compositor flash) |
|---|---:|---:|---:|
| FPS | 8,5–10,2 | 32,6–52,9 | **59,6–60,0** |
| Gecikme (ort.) | 430 ms | 38–85 ms | **19–27 ms** |
| JS + React'e giden ana iş parçacığı süresi | 652–750 ms/sn | 60–85 ms/sn | 99–101 ms/sn ¹ |
| Saniyede gerçekten işlenen mesaj | 574–666 | 996–1000 | **997–1000** |
| Gelen mesaj başına satır render | 20 | 0,3–0,5 | 0,5–0,6 ¹ |

Aralıklar ayrı ölçüm turlarındandır; 6× yavaşlatmada turlar arası fark büyüktür. Optimize sürümün *en kötü*
turu, naif sürümün *en iyi* turunu her metrikte geçer; yayındaki sürümün en kötü turu da optimize sürümün en
iyisini FPS ve gecikmede geçer. "Yayındaki sürüm" sütunu daha sonraki bir ölçüm oturumundandır (aynı oturumda
optimize sürümle dönüşümlü ölçüldü).

¹ "Optimize"den yüksek, çünkü yayındaki sürüm ~33–53 yerine gerçekten saniyede ~60 kare çiziyor: daha çok kare,
daha çok güncelleme ve daha çok satır render demek. Akışa yetişmenin bedeli bu.

**Hızlı bir makinede (MacBook Air M2, 1×)** iki sürüm de 60 FPS ve ~11 ms gecikme tutar, ama 1000 mesaj/sn'de
naif sürüm ana iş parçacığında **137 ms/sn** harcar, optimize sürüm **23 ms/sn** (6× daha az); satır render
**20.000/sn**'ye karşı **676/sn** (30× daha az). FPS tek başına bu maliyeti gizler; bkz. [dersler](#tr-dersler).

**Emir defteri** (canlı Coinbase, M2): defter bir **Web Worker**'da kurulur. 6× CPU'da BTC'ye geçiş (~1 MB snapshot,
~34.000 seviye) eskiden tıklama başına bir kez 50–83 ms'lik kare kaybettiriyordu; Worker ile en kötü kare **17–33 ms**
(çoğunlukla hiç kare kaybı yok), BTC akarken defterin ana iş parçacığı maliyeti 45–57'den **11–15 ms/sn**'ye düştü
([karar 8](#8-emir-defteri-sıralı-diziler-level2_batch-görünmeyen-değişiklikleri-atla),
[ölçümler](docs/measurements.md#web-worker-before--after)).

Tam yöntem, ham sayılar ve uyarılar: [`docs/measurements.md`](docs/measurements.md) (İngilizce).

### Özellikler

- **Canlı izleme listesi:** 20 parite için fiyat, 24 saatlik değişim %, 24 saatlik hacim (USD); fiyat değişince satır yeşil/kırmızı yanıp söner.
- **Enstrüman seçimi:** satıra tıklayın ya da ↑/↓/Home/End kullanın; detay paneli ve emir defteri seçimi izler.
- **Canlı emir defteri** (her taraf için en iyi 10 seviye): derinlik çubukları, bps cinsinden spread; seçim
  değişince, bağlantı kopunca veya bozuk veride yeniden senkronize olur. Yalnızca gerçek veri, simülatör
  çalışırken gizlenir; `?book=0` ölçümler için kapatır.
- **Fiyat alarmları:** seçili parite için "BTC X'in üstüne çıkınca / altına inince haber ver". Tüm paritelerin
  alarmları kare başına bir kez, yalnızca canlı fiyatlarla (simüle fiyatlarla asla) ve doğrudan store aboneliğiyle
  kontrol edilir; bir alarm tetiklenene kadar hiçbir şey yeniden render edilmez. Tetiklenen alarm sayfada bir
  bildirim gösterir (izin verirsen tarayıcı bildirimi de) ve bir daha tetiklenmez. Hemen tetiklenecek bir alarm
  açıklamayla reddedilir. Tarayıcıda saklanır.
- **Simüle alım-satım:** piyasa emri formu (Al/Sat, USD ya da coin cinsinden, %25/50/75/Max). Canlı emir
  defterinde seviye seviye ilerleyerek ortalama dolum fiyatını, bps cinsinden fiyat etkisini ve kullanılan seviye
  sayısını tahmin eder; tutarı, bakiyeyi, minimum tutarı ve defter derinliğini doğrular; onay ister, sonra
  **sanal parayla** (10.000 $, tarayıcıda saklanır, sıfırlanabilir) işler. Hiçbir yere bir şey gönderilmez;
  "Simulated" diye etiketlidir ve defter senkronize olurken, bağlantı kopukken ya da fiyatlar simüleyken kapanır.
- **Limit emirler:** "BTC 49.000'e inerse 0,02 BTC al". Açık emir harcayacağı USD'yi veya coin'i ayırır, iptal
  edilebilir, sayfa yenilenince kalır ve **canlı** fiyat limite değince (simülatör veya bayat fiyat asla) limit
  fiyatından gerçekleşir; ekranda bildirim çıkar, geçmişte *limit* etiketi görünür. Hemen gerçekleşecek bir limit
  reddedilir. Emirler yalnızca sayfa açıkken gerçekleşir: sunucu yok.
- **Simüle portföy:** sanal parayla aldıkların canlı fiyatlarla değerlenir: toplam değer ve getiri, coin
  bazında miktar, ortalama maliyet, güncel değer ve gerçekleşmemiş kâr/zarar, gerçekleşen kâr/zarar ve nakit.
  Maliyet ortalama maliyet yöntemiyle tutulur; bu takip eklenmeden önce alınan coin'lerde tahmin yerine
  "unknown" (bilinmiyor) yazar. Varlıklar asla simülatör fiyatıyla değerlenmez; bağlantı kopukken son bilinen
  değerler işaretlenir.
- **İşlem geçmişi + CSV:** her simüle alım ve satış (son 500 işlem): zaman, parite, miktar, ortalama fiyat,
  toplam ve her satışın kesinleştirdiği kâr/zarar; pariteye göre süzülebilir. **Export CSV** bunu standart,
  virgülle ayrılmış bir dosya olarak indirir (saatler UTC, sayılar sade). Dosya tarayıcıda oluşturulur, hiçbir
  yere yüklenmez.
- **Navbar ve Hakkında:** tek sayfada bölümler arasında gezdiren sabit üst çubuk (canlı bağlantılar kopmaz) ve
  problemi, yapılanları ve ölçülmüş önce/sonra sonuçlarını anlatan Türkçe + İngilizce kısa bir bölüm.
- **Favoriler ve sıralama:** bir pariteyi yıldızlayınca en üste sabitlenir; sütun başlığına tıklayınca pariteye,
  fiyata, 24 saatlik değişime veya USD hacmine göre sıralanır (ilk tık, ters, kapalı). İkisi de bu tarayıcıda
  saklanır. Canlı bir sütuna göre sıralı tablo saniyede en fazla bir kez, fare satırların üzerindeyken hiç yeniden
  dizilmez; böylece satır tıklarken kaçmaz. Ok tuşları ekrandaki sırayı izler.
- **Detay paneli:** seçili parite için fiyat, 24 saatlik değişim ve seçtiğin aralıkta elle yazılmış bir SVG çizgisi:
  **1H** (1 dakikalık kapanışlar), **24H** (5 dakikalık), **1W** (saatlik), **1M** (6 saatlik) veya **3M** (günlük);
  Coinbase REST'ten gelir, uç nokta tarayıcı CORS'una izin veriyor. Her aralık, bir zaman penceresinde en fazla 300
  mumluk tek bir istektir; son noktayı canlı ticker hareket ettirir. Parite veya aralık değişince önceki istek iptal
  edilir; yükleniyor, hata (tekrar dene), boş ve simülatör durumları var.
- **Bayat veri etiketlenir:** ekranda fiyatlar varken bağlantı koparsa değerler soluklaşır ve bir uyarı ne kadar
  eski olduklarını gösterir; ekrandaki satırdan eski tick'ler atılır, böylece yeniden bağlanınca eski ve yeni akış
  karışmaz; fiyat geçmişi, boşluğu doldurmak için yeniden bağlanınca tekrar çekilir. Performans paneli alınan,
  birleştirilen (hiç çizilmeyen), bozuk ve sırası bozuk mesajları ayrı gösterir.
- **Simülatör:** 10–1000 mesaj/sn hız kaydırıcısı; çalışırken Coinbase ile simülatör arasında geçiş.
- **Otomatik yeniden bağlanma:** üstel geri çekilme + jitter, sessiz bağlantı bekçisi (watchdog) ve yeniden abonelik;
  durum rozeti canlı geri sayım gösterir, **Drop connection** düğmesi toparlanmayı gösterir.
- **Performans paneli:** mesaj/sn, gecikme (ort. / p95 / maks.), FPS, ana iş parçacığı JS %, satır render/sn,
  mesaj başına render. Ölçüm kayıtları `window.__tickstreamPerf.history` üzerinden de okunabilir.

### Mimari

```mermaid
flowchart TD
    subgraph Sources["TickSource (arayüz)"]
        WS["ReconnectingSocket<br/>geri çekilme · jitter · bekçi"] --> CB["CoinbaseFeed<br/>abonelik · parseFeedMessage"]
        SIM["SimulatorFeed<br/>10–1000 mesaj/sn<br/>mesaj başına bir görev"]
    end
    CB -- Tick --> BUF
    SIM -- Tick --> BUF
    BUF["TickBuffer<br/>Map: parite → en son<br/>birleştirme"] -- "rAF: kare başına ≤ 1 aktarım" --> STORE["Zustand store<br/>applyTicks (tek set)"]
    STORE -- "s.rows[id]" --> ROW["Row × 20<br/>memo + satır bazlı seçici"]
    ROW --> DOM[(DOM)]
    STORE -- selectedProductId --> SOCK["Defter soketi (ana iş parçacığı)<br/>level2_batch + heartbeat"]
    SOCK -- "ham mesajlar" --> BF
    subgraph Worker["Web Worker"]
        BF["BookFeed<br/>vekil soket üzerinde"] --> OB["OrderBook<br/>sıralı diziler · ikili arama"]
    end
    OB -- "16 ms'de ≤ 1 durum<br/>merdiven + Float64Array (aktarılır)" --> OBP["OrderBookPanel<br/>rAF, yalnızca görünen kısım değişince"]
    REST["Coinbase REST<br/>5 dakikalık mumlar"] --> DP["DetailPanel<br/>SVG çizgi"]
    STORE -- "canlı fiyat → son nokta" --> DP
```

1. **Kaynaklar** ham girdiyi tek tip bir `Tick`'e çevirir. Arayüz yalnızca `TickSource` arayüzünü bilir
   (`start`, `stop`, isteğe bağlı `simulateDrop` / `retryNow`); verinin nereden geldiğini bilmez.
2. **`TickBuffer`** her parite için yalnızca en son tick'i tutar ve tek bir `requestAnimationFrame` planlar.
3. Tarayıcı çizmeden hemen önce tampon, toplu veriyi **`applyTicks`**'e verir; o da store'u **bir kez** günceller.
   Değişmeyen satırlar nesne kimliğini korur.
4. Her **`Row`** yalnızca `rows[productId]`'e abonedir; Zustand referansı değişmeyen satırları atlar.
   Tablonun kendisi hiçbir şeye abone değildir ve yeniden render edilmez.
5. **Emir defteri** kendi soketini kullanır (`level2_batch` + `heartbeat`); seviyeler sıralı dizilerde tutulur ve
   panel rAF içinde yalnızca görünen ilk seviyeler değiştiğinde çizilir.
6. **Detay paneli** geçmişi Coinbase REST'ten alır; son noktayı store'daki canlı fiyat günceller.

```
src/
├── lib/
│   ├── feed/   types · parse · coinbase · simulator · tick-buffer · products · source
│   ├── book/   sorted-levels · order-book · parse-book · book-feed · ladder · book.worker · book-client
│   ├── chart/  candles (REST, ayrıştırma, canlı nokta, SVG)
│   ├── net/    backoff · reconnecting-socket   (React'siz, Coinbase'siz)
│   ├── perf/   monitor (saf sayaçlar) · runtime (rAF kancaları)
│   └── format.ts · list-nav.ts                (biçimleyici, klavye)
├── store/      ticker-store                    (Zustand + saf applyTick)
├── hooks/      useTickSource · useOrderBook · usePriceHistory
└── components/ Dashboard · Watchlist · DetailPanel · AlertsPanel · OrderTicket · OrderBookPanel · …
```

<a id="tr-kararlar"></a>

### Tasarım kararları

Her madde: **ne**, **neden** ve **bedeli ne**.

#### 1. Sınırda ayrıştır, asla hata fırlatma
`parseFeedMessage(raw, receivedAt)`, ayrık bir birleşim döndüren saf bir fonksiyondur
(`tick | subscriptions | error | ignored | invalid`). Coinbase sayıları metin olarak gönderir; boş metinler açıkça
reddedilir, çünkü `Number("") === 0` eksik bir fiyatı $0 gösterirdi.
- **Neden:** içerideki hiçbir kod kötü veriye karşı savunma yapmak zorunda kalmaz; 1000 mesaj/sn'de tek bir bozuk
  mesaj akışı çökertmemeli. `never` ile kapsamlı bir `switch`, yeni bir mesaj türünü derleme hatasına çevirir.
- **Bedeli:** kayda değer bir şey yok; biraz doğrulama kodu.

#### 2. `requestAnimationFrame` ile birleştir + toplu güncelle
Mesajlar bir `Map<productId, Tick>`'e gider; bir karedeki ilk ekleme, her şeyi tek seferde aktaran tek bir rAF planlar.
- **Neden:** ekran saniyede en fazla ~60 durum gösterebilir. Kimsenin göremeyeceği ara değerleri render etmek
  tamamen israftır. Store güncellemeleri mesaj hızıyla değil, karelerle sınırlanır.
- **Bedeli:** **birleştirilen ara değerler hiç gösterilmez.** "Son fiyat" listesi için doğru; her olayın önemli olduğu
  işlem akışı veya emir geçmişi için yanlış. Bir değer tamponda en fazla bir kare bekleyebilir (ölçüldü: net gecikme
  kaybı yok, çünkü rAF içinde render etmek aynı karenin boyamasına yetişir).

#### 3. Satır bazlı abonelik + yapısal paylaşım
`applyTicks`, `rows` haritasını bir kez kopyalar ve yalnızca değişen kayıtları değiştirir; her memo'lu `Row`
`s.rows[id]`'yi seçer.
- **Neden:** "bir mesaj 20 satırı yeniden render eder" durumunu "değişen bir parite tek satırı render eder"e çevirir.
- **Bedeli:** 1 yerine 20 store aboneliği (önemsiz); değişmezlik disiplinine dayanır, bu da testlerle güvence
  altında (`applyTicks` dokunulmayan satırların kimliğini korur).

#### 4. Naif sürümü kayırmayan bir simülatör
Her simüle mesaj, gerçek bir WebSocket mesajı gibi `MessageChannel` ile **kendi görevinde** gönderilir ve işlendiği
anda değil, üretildiği anda zaman damgası alır.
- **Neden:** React 18+ aynı görevdeki güncellemeleri toplar. Tek döngüde 10 güncelleme yapan bir simülatör React'in
  bunları birleştirmesine izin verir ve naif sürümün maliyetini gizlerdi. Üretim anında damgalamak, tıkanmış görev
  kuyruğunda bekleyen sürenin gecikmeye yansımasını sağlar. `setInterval` 1000/sn'ye ulaşamaz (≥ 4 ms sınırı), bu
  yüzden 10 ms'lik bir pompa `geçen süre × hız` kadar mesaj üretir ve küsuratı bir sonrakine taşır.
- **Bedeli:** ana iş parçacığı boğulduğunda 250 ms'lik yetişme sınırı mesaj düşürür (sonuçlarda belgelendi:
  naif sürüm 1000 mesaj/sn'nin yalnızca 574–666'sını işleyebildi).

#### 5. Yeniden bağlanma: ayrı ve test edilebilir bir durum makinesi
`ReconnectingSocket` ne Coinbase'i ne de React'i bilir.
- **Eşit (*equal*) jitter'lı üstel geri çekilme:** bekleme ∈ [tavan/2, tavan], tavan = 500 ms × 2ⁿ, en fazla 30 sn.
  Jitter bir kesintiden sonra istemcileri dağıtır (hepsi aynı anda saldırmaz); "tam" yerine "eşit" jitter, beklemenin
  büyümeye devam etmesini garanti eder, ara sıra ~0 ms'de yeniden denemez.
- **Deneme sayacı `open`'da değil, ilk *mesajda* sıfırlanır.** Bağlantıyı kabul edip hemen kapatan bir sunucu,
  aksi hâlde istemcileri hızlı bir deneme döngüsüne hapsederdi. (Mutasyon testiyle doğrulandı: sıfırlamayı `open`'a
  taşımak tam olarak o testi bozuyor.)
- **Bekçi (watchdog):** 10 sn mesaj gelmezse soket ölü sayılır ve yeniden bağlanılır. Hiç `onclose` tetiklemeyen
  yarı açık TCP bağlantılarını yakalar. Her mesajda bir zamanlayıcı sıfırlamak yerine son mesaj zamanını kaydeder
  ve saniyede bir kontrol eder.
- Her yeniden bağlanmada **yeniden abone olur**; atılmış soketlerden gelen **geç olayları yok sayar**; hâlâ
  `CONNECTING` olan bir soketi ancak açıldığında kapatır (tarayıcı uyarısını önler); `online` olayında beklemeyi atlar.

#### 6. Ölçümü React'in dışında tut
Sayaçlar düz bir nesnede (`PerfMonitor`) durur; panel saniyede bir anlık görüntü okur.
- **Neden:** sayaçlar React state'i olsaydı, render'ları ölçmek render'a sebep olurdu.

#### 7. Flash: satır başına tek, yalnızca compositor'da çalışan katman
Rengi satırın `::after` katmanı taşır; yalnızca `opacity` animasyonla değişir. Yeniden başlatma, `flashSeq`'in tek/çift
olmasına göre birebir aynı tanımlı iki keyframe (`flash-a` / `flash-b`) arasında geçişle yapılır; hiçbir DOM düğümü
yeniden oluşturulmaz.
- **Neden:** animasyon sürerken yeniden boyama olmaz ve animasyonlar neredeyse her karede yeniden başlarken kurulacak
  yalnızca 20 katman vardır (bkz. [ders #6](#tr-dersler)).
- **Bedeli:** bir `<tr>` üzerinde `position: relative`'e dayanır (modern tablo düzeni destekliyor).
  `prefers-reduced-motion` açıkken flash kapalıdır.

<a id="tr-karar-8"></a>

#### 8. Emir defteri: sıralı diziler, `level2_batch`, görünmeyen değişiklikleri atla
Her taraf tüm seviyelerin (BTC için ~34.000) sıralı bir dizisidir ve ikili aramayla güncellenir.
- **Neden `level2_batch`:** Coinbase'in `level2` kanalı artık kimlik doğrulama istiyor; `level2_batch` herkese açık
  (güncellemeler 50 ms'de bir toplanır) ve demoyu ücretsiz ve anahtarsız tutar.
- **Neden sıralı dizi:** ilk 10'u gösteriyoruz ama her seviyeyi tutmak zorundayız, çünkü en iyi fiyat silinince bir
  sonraki ortaya çıkar. İkili arama + splice basit ve önbellek dostudur; rastgele bir model testine ve canlı bir
  tutarlılık testine (`npm run test:live`) karşı doğrulandı.
- **Render atlama:** panel her güncellemede değil, yalnızca *görünen* merdivenin imzası değiştiğinde rAF içinde çizilir.
- **Yeniden senkronizasyon:** parite değişimi, yeniden bağlanma veya bozuk bir mesaj defteri atar ve yanlış olabilecek
  bir defteri yamamak yerine taze bir snapshot bekler.
- **Web Worker:** ~1 MB'lık BTC snapshot'ını ayrıştırmak 6× CPU'da ana iş parçacığında 40–45 ms sürüyor, her geçişte bir kez
  50–83 ms'lik kare kaybettiriyordu. Defter artık bir Worker'da: ayrıştırma, kurma, güncellemeleri uygulama ve merdiveni
  biçimlendirme orada. Worker 16 ms'de en fazla bir durum gönderir: görünen merdiven ve emir formu için taraf başına en iyi
  1.000 seviye, kopyalanmadan *aktarılan* `Float64Array`'ler olarak. **Soket ana iş parçacığında kalır** ve ham mesajları
  iletir: Playwright'ın WebSocket yönlendirmesi Worker içinde açılan soketleri göremiyor, uçtan uca testler Coinbase'i
  taklit edemezdi. Worker değişmemiş `BookFeed`'i bir vekil soket üzerinde çalıştırır; yeniden bağlanma mantığı ve
  testleri olduğu gibi kaldı.
- **Sonuç (canlı, 6×):** BTC'ye geçişte en kötü kare 50–83 → **17–33 ms**; akış sırasında defterin ana iş parçacığı maliyeti
  45–57 → **11–15 ms/sn** ([ölçümler](docs/measurements.md#web-worker-before--after)).
- **Bedeli:** snapshot başına Worker'a ~1 MB'lık bir metin kopyası, ikinci bir iş parçacığı ve bir yedek yol: Worker
  başlatılamazsa defter eskisi gibi ana iş parçacığında kurulur (ölçümler için `?bookWorker=0` bunu zorlar).

#### 9. Veri canlı değilse söyle
- **Bayatlık bağlantı düzeyindedir**, parite başına değil: bir dakikadır işlem görmeyen sessiz bir parite hâlâ en son
  fiyatını gösterir. Kaynak yeniden bağlanıyorsa *ve* daha önce canlı veri gösterildiyse fiyatlar hemen soluklaşır ve
  2 sn sonra bir uyarı bandı çıkar (1 sn'lik "Drop connection" demosu bant göstermesin diye).
- **Eski ve yeni akış karışmaz:** ekrandaki satırdan eski bir tick atılır ve sayılır.
- **Sıfırlarla doldurulmuş grafik yok:** HTTP hataları tekrar deneme düğmeli bir hata durumuna dönüşür; boş yanıt
  "işlem yok" der; yeniden bağlanınca geçmiş, boşluğu doldurmak için arka planda yeniden çekilir.
- **Yolda bulunan:** `WebSocket` kurucusunun kendisi hata fırlatırsa (örneğin bir CSP `SecurityError`), hiçbir kapanış
  olayı tetiklenmez; uygulama sonsuza dek "Connecting…"ta kalıyordu. Artık geri çekilip yeniden deniyor.

### Nasıl ölçülüyor

- **Gecikme:** *verinin hazır olduğu an* → *değerin göründüğü karenin boyamasının hemen sonrası*. Kare döngüsü
  rAF'tan bir `MessageChannel` görevi gönderir; bu görev o karenin stil/düzen/boyamasından sonra çalışır.
- **Ana iş parçacığı (JS):** store güncellemesinden React'in commit'i bitene kadar. React 19, dışarıdan tetiklenen
  güncellemeleri bir mikro görevde render eder; güncellemeden sonra kuyruğa alınan bir mikro görev commit'ten sonra çalışır.
  Bu sıra iki yolda da deneysel olarak doğrulandı (3.054/3.054 ve 198/198 örnek).
- Yalnızca production build'ler, sekme önde (gizli sekmeler rAF'ı ~1/sn'ye kısar), 3 sn ısınma, her hız için
  5 × 1 sn örnek, build'ler aynı oturumda **dönüşümlü** ölçülür.
- Tekrarlamak için: build alın, `npx next start -p 3001`, sayfayı açın, [`scripts/measure.js`](scripts/measure.js)
  dosyasını DevTools konsoluna yapıştırın.

<a id="tr-dersler"></a>

### Dersler (post-mortem)

Beklendiği gibi gitmeyenler ve öğrettikleri.

**1. Naif sürüm hızlı bir dizüstünde "çalışıyordu".**
1000 mesaj/sn'de naif sürüm M2'de 60 FPS tuttu. Tahmin (mesaj başına 20 render) tam doğruydu, ama FPS ve gecikme bunu
göstermedi. Ana iş parçacığı metriği eklenince her saniyenin %14–23'ünün (oturuma göre) anlamsız render'lara gittiği
ortaya çıktı; 6× CPU yavaşlatma bunu 1000 mesaj/sn'de 8,5–10,2 FPS ve 430 ms ortalama gecikmeye çevirdi.
*Ders: FPS geriden gelen, gürültülü bir göstergedir. İşi ölçün ve ortamı belirtin; cihaz olmadan "hızlı" bir şey ifade etmez.*

**2. İlk ölçümümüz optimizasyonun gecikmeyi kötüleştirdiğini söyledi.**
Optimize sürümün gecikmesi 25 ms, naifinki 9 ms okundu. Hata ölçüm aracındaydı: bitiş noktası "commit'ten sonraki ilk
rAF" idi, ama optimize sürüm commit'i *rAF içinde* yapıyor, bu yüzden bir sonraki rAF koca bir kare sonra geliyor.
Bitiş noktası "bu karenin boyamasından sonra" olarak yeniden tanımlanınca (iki sürüme de aynen uygulandı) optimize
sürümün gecikmesi ~11 ms çıktı.
*Ders: bir sonuç mekanizmayla çelişiyorsa, koddan önce ölçümden şüphelenin.*

**3. İki ölçüm hatası daha.** Gecikme örnekleri zaman damgasına göre tekilleştiriliyordu, ama simülatör bir pompanın
tüm mesajlarını tek bir zamanla damgalıyor; bu yüzden 1000 mesaj yalnızca 799 örnek üretti. Ölçüm betiği de bir halka
tamponun uzunluğunun artmasını bekliyordu; tampon dolunca uzunluk hiç artmadığı için kullanıcının tarayıcısında takıldı.

**4. Aynı kod 211–226 ms/sn ölçüldü, bir saat sonra 125–149 ms/sn.**
Isınma, güç durumu ve arka plan sekmeleri mutlak sayıları çok oynatır. Çözüm yöntemseldi: yalnızca art arda,
dönüşümlü ölçülen build'leri karşılaştırın ve aralık raporlayın.

**5. Gerçeklik varsayımlardan farklıydı.** Coinbase "onlarca" değil ~95–160 mesaj/sn gönderiyor ve dalgalı geliyor
(aynı 5 saniyede 24–256 mesaj/sn). Ortalamalara değil, dalgalara göre tasarlayın.

**6. Kalan darboğaz JavaScript değildi ve ders kitabı çözümü işe yaramadan önce ters tepti.**
6×'te optimize sürüm ana iş parçacığının yalnızca %6–9'unu JS'e harcıyordu, yine de ~33–53 FPS'te tıkanıyordu. Şüpheli
boyamaydı: flash `background-color`'ı animasyonla değiştiriyordu, bu da her karede yeniden boyama demek. Ders kitabı
çözümü yalnızca bir compositor özelliği olan `opacity`'yi değiştirmek. [`perf/opacity-flash`](https://github.com/aysecetin/tickstream/tree/perf/opacity-flash)
dalında geliştirildi, üç build tek oturumda dönüşümlü ölçüldü
([ayrıntılar](docs/measurements.md#paint-experiment-opacity-flash)):

| 6× CPU, FPS / ort. gecikme | `background-color` | `opacity`, **hücre** başına katman (80 katman) | `opacity`, **satır** başına katman (20 katman) |
|---|---:|---:|---:|
| 100 mesaj/sn | 44,1–48,2 / 46–53 ms | 47,5–60,0 / 17–55 ms | **60,0 / 14 ms** |
| 1000 mesaj/sn | 40,9–49,4 / 45–71 ms | 10,4–18,7 / 140–266 ms | **59,6–60,0 / 19–27 ms** |

İlk opacity denemesi (hücre başına bir katman) 1000 mesaj/sn'de açık bir **gerilemeydi**; 2 oturumda 4 turda tekrarlandı.
O hızda her parite neredeyse her karede güncellenir, yani her karede düzinelerce animasyon *yeniden başlar* ve her
başlangıç/bitiş tarayıcıya bir compositor katmanı kurdurup söktürür. Katmanı hücreden satıra taşımak (aynı görüntü, aynı
yeniden başlama sıklığı, 4× daha az katman) en kötü seçeneği en iyiye çevirdi: her hızda, 6×'te bile 60 FPS. Yayındaki sürüm bu.
*Ders: "yalnızca opacity/transform'u animasyonla değiştir" kuralı* çalışan *animasyon için geçerlidir. Animasyonların ne
sıklıkla başladığı veya kaç katman oluşturduğu hakkında bir şey söylemez. Yüksek frekanslı bir akışta yeniden başlama
maliyeti × katman sayısı baskın çıkar. (FPS'ten çıkarım; henüz bir Performance kaydıyla doğrulanmadı.)*

**7. 6× yavaşlatmada 100 mesaj/sn sonuçları belirsizdi** (iki build de çok dalgalandı). Bu, sayfa yüklendikten sonra
ölçülen ilk hızdı; betik artık başlamadan önce fazladan 5 sn bekliyor.

### Yerelde çalıştırma

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 251 birim testi (Vitest)
npm run test:live    # isteğe bağlı: emir defterini canlı Coinbase ile karşılaştırır (ağ gerekir)
npx playwright install chromium   # bir kez
npm run test:e2e     # 14 uçtan uca + performans testi (Playwright, üretim derlemesi)
npm run typecheck && npm run lint
npm run build && npm start
```

### Testler

23 dosyada 251 test; hepsi saf TypeScript, tarayıcı veya ağ gerekmez:

| Alan | Neler kapsanıyor |
|---|---|
| `parse` | geçerli ticker, `Number("")` tuzağı, bozuk JSON, ikili mesajlar, hata/abonelik mesajları |
| `tick-buffer` | kare başına tek aktarım, birleştirme, boşta kare yok, `dispose`, `onFlush` hata fırlatınca toparlanma |
| `backoff` | ikiye katlama, eşit jitter sınırları, 30 sn tavan, çok büyük denemelerde taşma, istemciler arası dağılım |
| `reconnecting-socket` | bağlantı zaman aşımı, kurucunun hata fırlatması, yeniden bağlanma + yeniden abonelik, büyüyen beklemeler, ilk mesajda sıfırlama, eski olayların yalıtımı, bekçi, beklerken / bağlanırken `stop` |
| `simulator` | 10–1000/sn hız doğruluğu, küsurat taşıma, arka planda yetişme sınırı, gecikmeye dahil kuyruk beklemesi |
| `ticker-store` | yön/flash mantığı, değişmezlik, toplu güncelleme başına tek bildirim, dokunulmayan satırların kimliği, sırası bozuk tick'i atma, bayatlık seçicisi |
| `book/*` | sıralı seviyeler + ikili arama, snapshot/güncelleme/sıfır miktarlı seviyeyi silme, rastgele model kontrolü, `level2_batch` ayrıştırma, seçim değişimi / kopma / bozuk mesajda yeniden senkronizasyon, merdiven |
| `trade/limit` | ayrılan ve kullanılabilir bakiye, emir verme kuralları (anında gerçekleşme yok), limitin geçilmesi, yalnızca değişen canlı fiyatların tetiklemesi, limit fiyatından tek sefer gerçekleşme, iptal ve sıfırlama |
| `watchlist/sort` | favorilerin üstte kalması, her sütuna göre sıralama, verisi olmayan paritelerin sonda olması, başlık tıklama döngüsü, kayıtlı tercihlerin okunması |
| `chart/candles` | mum ayrıştırma, canlı son nokta birleştirme, SVG path, HTTP yükleniyor/hata/boş/iptal durumları; her aralığın geçerli tek bir Coinbase isteği olması (kabul edilen mum boyutu, ≤ 300 mum), zaman penceresi ve canlı pencerenin aralığın kendi uzunluğunda kayması |
| `trade/fill`, `trade-store` | piyasa emri dolum hesabı (son seviyeden kısmi dolum, fiyat etkisi, yetersiz derinlik), doğrulama mesajları, ondalık girişi ayrıştırma, alım/satım sonrası bakiye, "hepsini sat" sonrası kırıntı kalmaması |
| `trade/portfolio`, `trade-store` | alımlar ve kısmi satışlarda ortalama maliyet, gerçekleşen kâr/zarar, bilinmeyen maliyetin bilinmez kalması, her fiyat yokken kısmi toplam göstermeme, kayıtlı hesapların taşınması |
| `trade/history`, `trade-store` | CSV satırları (UTC saat, kayan nokta kırıntısı olmadan, kuruş yuvarlama), bilinmeyen kâr/zararın "unknown" kalması, tırnaklama ve formül etkisizleştirme, dosya adı; emir başına gerçekleşen kâr/zarar, benzersiz kimlik, 500 emir sınırı |
| `alerts`, `alert-store` | hemen tetiklenecek alarmı reddetme, hedefe dokunmanın sayılması, yalnızca değişen paritelerin kontrolü, hedefin ötesine atlayan fiyatın da tetiklemesi, alarmın tek kez tetiklenmesi |
| `StaleNotice`, `list-nav` | 2 sn bekleme süresi ve veri yaşı, klavye gezinmesi |
| `perf/monitor` | saniye başına oranlar, ort./p95/maks., pencere sıfırlama, bellek sınırı |

Zamanlayıcılar sahtedir (`vi.useFakeTimers`) ve `WebSocket` bellek içi bir taklitle değiştirilir; bu yüzden 30 sn'lik
bir geri çekilme testi milisaniyeler içinde çalışır.

#### Uçtan uca ve performans testleri

`npm run test:e2e`, Chromium'da bir **üretim derlemesine** karşı 14 Playwright testi çalıştırır. Coinbase'in
yerine, onun WebSocket protokolünü (ticker, `level2_batch` snapshot, heartbeat) konuşan ve REST mumlarını
sunan yerel bir taklit kullanılır ([`e2e/fake-coinbase.ts`](e2e/fake-coinbase.ts)). Böylece testler
deterministiktir ve ağ gerekmez. Bir test tüm soketleri koparabilir ya da yeni bağlantıları reddedebilir.

| Test | Neyi kontrol ediyor |
|---|---|
| Akışlar | 20 satırın hepsinde canlı fiyat; parite seçimi (tıklama ve ↓) detay panelini ve defteri taşır; grafik aralığı düğmeleri (1H, 24H, 1W…) doğru mum boyutunu yeniden çeker ve grafiği yeniden adlandırır, başka parite seçilince aralık korunur; simüle alım defterden dolar, portföye düşer ve sayfa yenilenince kalır; alım ve ardından satış, gerçekleşen zararla işlem geçmişinde görünür, CSV olarak iner ve sayfa yenilenince kalır; favoriler üstte kalır, sütun başlıkları sıralar ve ikisi de sayfa yenilenince korunur; limit emir bakiyeyi ayırır, sayfa yenilenince kalır, fiyat limite gelince gerçekleşir ve iptal edilebilir; bakiyeyi aşan emir reddedilir; simülatör etiketlidir, defteri ve alım-satımı kapatır; kesintide fiyatlar soluklaşır, bayat veri uyarısı çıkar, alım-satım durur ve sonra toparlanır; **Drop connection** yeniden bağlanır; defter Worker'da kurulur (`?bookWorker=0` ile ana iş parçacığında) |
| Performans eşiği | 1000 mesaj/sn'de simülatör (defter kapalı), [`scripts/measure.js`](scripts/measure.js) gibi `window.__tickstreamPerf`'ten okunur: **mesaj başına satır render < 1** ve **> 900 mesaj/sn işlenir** (yapısal, her makinede geçerli); ayrıca çöküşü yakalamak için FPS > 30 ve p95 gecikme < 100 ms |
| Derin defter geçişi | gerçeği büyüklüğünde sahte bir BTC defteri (34.000 seviye, ~860 KB), 6× CPU'da, aynı çalıştırmada 3 kez Worker ile, 3 kez ana iş parçacığında: Worker'ın ortanca en kötü karesi en az %20 daha düşük olmalı (ölçülen fark ~%40: M2'de 50'ye karşı 83 ms, GitHub sunucusunda 150–167'ye karşı 250–267 ms). Mutlak değil karşılaştırmalı: Playwright'ın taklidi 860 KB'lık mesajı sayfanın ana iş parçacığında teslim ediyor, gerçek Coinbase mesajlarında olmayan bir maliyet |

Eşik bilerek bozularak denendi: her satırı tüm `rows` haritasına abone yapmak, mesaj başına render'ı
0,66'dan 1,2'ye çıkardı ve test kırıldı.

**CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) her push ve pull request'te lint, tip kontrolü,
birim testleri ve derlemeyi çalıştırır, ardından Playwright testlerini bu derlemeye karşı koşar. HTML raporu
7 gün saklanır.

<a id="tr-sinirlamalar"></a>

### Sınırlamalar ve sonraki adımlar

- **Katman çalkantısı açıklaması** (ders #6) FPS'ten çıkarıldı; Paint ile Layerize/Commit sürelerini karşılaştıran bir
  Performance kaydı bunu doğrular.
- **Coinbase gecikmesi** `onmessage`'dan ölçülüyor; ağ ve tarayıcı içi kuyruk beklemesi görünmüyor.
  Bu yüzden önce/sonra karşılaştırması simülatörle yapılıyor.
- **20 satır** sanallaştırma gerektirmez; binlerce satır gerektirirdi (yalnızca görünen satırları render etmek).
- **Ticker ayrıştırması** hâlâ ana iş parçacığında (küçük, ve birleştirme onu ucuz tutuyor); emir defteri bir Web Worker'a
  taşındı ([karar 8](#8-emir-defteri-sıralı-diziler-level2_batch-görünmeyen-değişiklikleri-atla)).
- **DevTools/CDP'nin CPU yavaşlatması yalnızca sayfanın ana iş parçacığını yavaşlatır**; 6× ölçümlerinde Worker'ın kendi
  süreleri tam hızdadır. Gerçek yavaş bir telefonda Worker da yavaşlar, ama ana iş parçacığının dışında.
- **Limit emirler sayfanın açık olmasını ister.** Tarayıcıda canlı ticker'a göre kontrol edilirler; sekme kapalı
  veya çevrimdışıyken limiti geçip geri dönen fiyat emri gerçekleştirmez. Arka plandaki sekme daha seyrek
  kontrol edilebilir.
- **CSV virgülle ayrılmıştır.** Google E-Tablolar, Numbers ve İngilizce Excel doğrudan açar; ondalık ayırıcısı
  virgül olan Excel (ör. Türkçe) her satırı tek sütuna koyar: *Veri → Metin/CSV'den* ile açıp ayırıcı olarak
  "Virgül" seçin. Noktalı virgüllü dosya ise diğer bütün araçları bozardı.
- Coinbase'in `heartbeat` kanalı (emir defteri soketi zaten kullanıyor), izleme listesinin genel 10 sn'lik bekçisinin
  yerine daha sıkı bir canlılık sinyali olabilir.
- **İki soket** (ticker + emir defteri) parçaları bağımsız tutar; tek ortak soket bağlantı sayısını yarıya indirir,
  ama parçaları birbirine bağlar.

[↑ English](#en)
