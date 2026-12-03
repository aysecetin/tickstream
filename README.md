# Tickstream

<a id="en"></a>**[EN](#en) | [TR](#tr)**

**Live demo: [tickstream-azure.vercel.app](https://tickstream-azure.vercel.app)**. Try the simulator at
1000 msg/s, then press **Drop connection** to watch it reconnect.

<a id="screenshots"></a>**Screenshots** (taken from the live site):

| Live Coinbase data: watchlist, chart, order book | Selected pair: 24h chart + order book |
|---|---|
| ![Live view with watchlist, BTC chart and order book](docs/screenshots/live.jpg) | ![ETH detail panel and order book with depth bars and spread](docs/screenshots/book.jpg) |
| **Simulator at 1000 msg/s:** 60 FPS, labeled as simulated; chart and book hide | **Connection lost:** prices dimmed, age shown, reconnecting with backoff |
| ![Simulator at 1000 messages per second](docs/screenshots/simulator.jpg) | ![Stale data notice while reconnecting](docs/screenshots/stale.jpg) |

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

**Order book** (live Coinbase, Brave, M2): about +30 ms/s of main thread at 1×, FPS unchanged. Switching
to BTC (~890 KB snapshot, ~34,000 levels) parses + builds in 14–24 ms at 1× (no dropped frame) and
41–58 ms at 6× (one 66–83 ms frame per click), so parsing stays on the main thread for now.

Full method, raw numbers and caveats: [`docs/measurements.md`](docs/measurements.md).

## Features

- **Live watchlist:** price, 24h change %, 24h volume (USD) for 20 pairs; rows flash green/red on price changes.
- **Instrument selection:** click a row or use ↑/↓/Home/End; the detail panel and order book follow it.
- **Live order book** (top 10 per side) with depth bars, spread in bps, and resync on switch/drop/bad data.
  Real data only, hidden while the simulator runs; `?book=0` turns it off for measurements.
- **Detail panel** for the selected pair: price, 24h change and a hand-rolled SVG line of the last ~25 h
  (5-minute closes fetched from Coinbase REST, which allows browser CORS), with the last point moved by the
  live ticker. Product switches abort the previous request; loading, error (retry), empty and simulator states.
- **Stale data is labeled:** when the connection drops with prices on screen, values dim and a notice shows
  how old they are; ticks older than the row on screen are dropped so a reconnect can't mix old and new
  streams; the price history refetches after a reconnect to fill the gap. The performance panel separates
  received, coalesced (never drawn), invalid and out-of-order messages.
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
    STORE -- selectedProductId --> BF["BookFeed<br/>level2_batch + heartbeat<br/>own socket"]
    BF --> OB["OrderBook<br/>sorted arrays · binary search"] -- "rAF, only if visible top changed" --> OBP["OrderBookPanel"]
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
│   ├── book/   sorted-levels · order-book · parse-book · book-feed · ladder
│   ├── chart/  candles (REST load, parse, live merge, SVG path)
│   ├── net/    backoff · reconnecting-socket          (no React, no Coinbase knowledge)
│   ├── perf/   monitor (pure counters) · runtime (rAF / paint hooks)
│   └── format.ts · list-nav.ts                       (cached Intl formatters, keyboard nav)
├── store/      ticker-store                           (Zustand + pure applyTick, stale selector)
├── hooks/      useTickSource · useOrderBook · usePriceHistory
└── components/ Dashboard · Watchlist · DetailPanel · OrderBookPanel · StaleNotice · PerfPanel · …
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
- **Cost:** a 890 KB BTC snapshot is parsed on the main thread: 14–24 ms at 1×, one 66–83 ms frame
  at 6× ([measurements](docs/measurements.md#order-book)). A Web Worker was considered and deferred.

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
npm test             # 168 unit tests (Vitest)
npm run test:live    # opt-in: order book vs. live Coinbase (network)
npm run typecheck && npm run lint
npm run build && npm start
```

## Tests

168 tests across 14 files, all pure TypeScript, no browser or network needed:

| Area | What's covered |
|---|---|
| `parse` | valid ticker, `Number("")` trap, malformed JSON, binary frames, error/subscription messages |
| `tick-buffer` | one flush per frame, coalescing, no idle frames, `dispose`, recovery when `onFlush` throws |
| `backoff` | doubling, equal-jitter bounds, 30 s cap, overflow on huge attempts, spread across clients |
| `reconnecting-socket` | connect timeout, constructor throwing, reconnect + resubscribe, growing waits, reset-on-first-message, stale-event isolation, watchdog, `stop` while waiting / while connecting |
| `simulator` | rate accuracy 10–1000/s, fractional carry, background catch-up cap, queue wait included in latency |
| `ticker-store` | direction/flash logic, immutability, single notification per batch, untouched rows keep identity, out-of-order drop, stale selector |
| `book/*` | sorted levels + binary search, snapshot/update/zero-size delete, randomized model check, `level2_batch` parsing, resync on switch / drop / bad message, ladder |
| `chart/candles` | candle parsing, live last-point merge, SVG path, HTTP loading/error/empty/abort states |
| `StaleNotice`, `list-nav` | 2 s grace period and age, keyboard navigation |
| `perf/monitor` | per-second rates, avg/p95/max, window reset, memory cap |

Timers are faked (`vi.useFakeTimers`) and `WebSocket` is replaced by an in-memory fake, so a 30 s
backoff test runs in milliseconds.

## Limitations & next steps

- **The layer-churn explanation** (post-mortem #6) is inferred from FPS; a Performance trace comparing
  Paint vs. Layerize/Commit time would confirm it.
- **Coinbase latency** is measured from `onmessage`; network and browser-internal queueing aren't visible.
  The before/after comparison therefore uses the simulator.
- **20 rows** don't need virtualization; thousands would (render only visible rows).
- At much higher rates, **parsing could move to a Web Worker** so the main thread only renders. The order
  book snapshot is the first candidate: at 6× CPU a BTC switch costs one 66–83 ms frame.
- Coinbase's `heartbeat` channel (already used by the order book socket) could replace the watchlist's
  generic 10 s watchdog with a tighter liveness signal.
- **Order book snapshot parsing** stays on the main thread; see decision 8 for the numbers.
- **Two sockets** (ticker + order book) keep the parts independent; one shared socket would halve
  connections at the cost of coupling.

---

<a id="tr"></a>

## Türkçe

[↑ English](#en)

**Canlı demo: [tickstream-azure.vercel.app](https://tickstream-azure.vercel.app)**. Simülatörü 1000 mesaj/sn'ye
çıkarın, sonra **Drop connection** ile bağlantıyı düşürüp kendi kendine toparlanmasını izleyin.

Yoğun fiyat akışı altında akıcı kalan, gerçek zamanlı bir kripto piyasa ekranı. Coinbase Exchange
WebSocket akışından 20 pariteyi canlı izler; seçili parite için **canlı emir defteri** ve **fiyat grafiği**
gösterir. Saniyede 10–1000 güncelleme üreten bir simülatör sayesinde render hattı zorlanabilir ve
**ölçülebilir**. Her şey Coinbase'in ücretsiz, kimlik doğrulama gerektirmeyen uç noktalarını kullanır.

**Gerçek ve simüle veri her zaman etiketlidir:** simüle fiyatların üstünde uyarı bandı vardır; emir defteri ve
grafik yalnızca gerçek Coinbase verisi gösterir; bağlantı koptuğunda fiyatlar soluklaşır ve ne kadar eski
oldukları yazar.

Proje bilerek iki aşamada geliştirildi: önce her mesajda yeniden render eden **naif** sürüm
([`naive-baseline`](https://github.com/aysecetin/tickstream/tree/naive-baseline) etiketi) yazılıp ölçüldü, sonra
**optimize** sürüm aynı yöntemle ölçüldü.

**Teknolojiler:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Zustand · Vitest

Ekran görüntüleri: [yukarıda](#screenshots).

### Tek ekranda vaka çalışması

| | |
|---|---|
| **Problem** | Bir piyasa ekranına saniyede yüzlerce güncelleme gelir, hem de dalgalar hâlinde. Her mesajda yeniden render etmek, FPS düşmeden çok önce ana iş parçacığını boşa harcar. |
| **Araştırma** | Önce naif sürüm yazılıp ölçüldü: mesaj başına 20 satır render; 6× yavaşlatılmış CPU'da, 1000 mesaj/sn'de 8,5–10 FPS ve 430 ms gecikme. Coinbase'in kendisi de ölçüldü: aynı 5 saniye içinde 24–256 mesaj/sn. |
| **Karar** | Parite başına birleştirme (coalescing), kare başına tek güncelleme, satır bazlı abonelik. Emir defteri için sıralı dizi + ikili arama ve görünen kısım değişmediğinde render atlama. |
| **Başarısız deney** | Ders kitabındaki "sadece opacity animasyonu" çözümü önce durumu *kötüleştirdi* (80 katman); satır başına tek katman (20 katman) en hızlısı çıktı. Yol boyunca kendi ölçüm araçlarımızda dört hata bulunup düzeltildi. |
| **Ölçülmüş sonuç** | 6× CPU, 1000 mesaj/sn: **59,6–60 FPS, 19–27 ms gecikme**; naif sürümde 8,5–10,2 FPS ve 430 ms. |
| **Sınırlamalar** | Örneğin 6× CPU'da BTC emir defterine geçiş hâlâ bir kez 66–83 ms'lik bir kare kaybettiriyor (aşağıda). |

### Sonuçlar

**6× CPU yavaşlatma, 1000 mesaj/sn** (Chrome DevTools; düşük seviye bir telefona yaklaşır):

| | Naif | Optimize render | **Yayındaki sürüm** (+ yalnızca compositor flash) |
|---|---:|---:|---:|
| FPS | 8,5–10,2 | 32,6–52,9 | **59,6–60,0** |
| Ortalama gecikme | 430 ms | 38–85 ms | **19–27 ms** |
| JS + React'e giden ana iş parçacığı süresi | 652–750 ms/sn | 60–85 ms/sn | 99–101 ms/sn |
| Saniyede gerçekten işlenen mesaj | 574–666 | 996–1000 | **997–1000** |
| Mesaj başına satır render | 20 | 0,3–0,5 | 0,5–0,6 |

Aralıklar ayrı ölçüm turlarındandır; 6×'te turlar arası fark büyüktür. Hızlı bir makinede (MacBook Air M2, 1×)
iki sürüm de 60 FPS tutar, ama 1000 mesaj/sn'de naif sürüm ana iş parçacığında **137 ms/sn** harcar,
optimize sürüm **23 ms/sn**. FPS tek başına bu maliyeti göstermez.

**Emir defteri** (canlı Coinbase, Brave, M2): 1×'te ana iş parçacığına yaklaşık +30 ms/sn ekler, FPS değişmez.
BTC'ye geçişte (~890 KB snapshot, ~34.000 seviye) ayrıştırma + kurulum 1×'te 14–24 ms (kare kaybı yok),
6×'te 41–58 ms (tıklama başına bir kez 66–83 ms'lik kare). Bu yüzden ayrıştırma şimdilik ana iş parçacığında.

Yöntem, ham sayılar ve uyarılar: [`docs/measurements.md`](docs/measurements.md) (İngilizce).

### Özellikler

- **Canlı izleme listesi:** 20 parite için fiyat, 24 saatlik değişim ve hacim; fiyat değişince satır yeşil/kırmızı yanıp söner.
- **Enstrüman seçimi:** satıra tıklayarak ya da ↑/↓/Home/End ile; detay paneli ve emir defteri seçimi izler.
- **Canlı emir defteri:** her taraf için en iyi 10 seviye, derinlik çubukları, bps cinsinden spread; seçim
  değişince, bağlantı kopunca veya bozuk mesajda yeniden senkronize olur. Yalnızca gerçek veri; `?book=0` ölçüm için kapatır.
- **Detay paneli:** fiyat, 24 saatlik değişim ve son ~25 saatin SVG fiyat çizgisi (Coinbase REST'ten 5 dakikalık
  kapanışlar); son nokta canlı akışla güncellenir. Yükleniyor, hata (tekrar dene), boş veri ve simülatör durumları var.
- **Bayat veri etiketlenir:** bağlantı koptuğunda fiyatlar soluklaşır ve yaşları yazılır; ekrandakinden eski tick'ler
  atılır, böylece yeniden bağlanınca eski ve yeni akış karışmaz; grafik kopmadan sonra boşluğu doldurmak için yenilenir.
- **Simülatör:** 10–1000 mesaj/sn hız ayarı; Coinbase ile simülatör arasında çalışırken geçiş.
- **Otomatik yeniden bağlanma:** üstel geri çekilme + jitter, sessiz bağlantı bekçisi (watchdog), yeniden abonelik,
  bağlantı zaman aşımı; rozet geri sayım gösterir.
- **Performans paneli:** mesaj/sn, gecikme (ort./p95/maks.), FPS, ana iş parçacığı %, satır render/sn,
  mesaj başına render; birleştirilen, bozuk ve sırası bozuk mesaj sayıları. `window.__tickstreamPerf.history` ile de okunur.

### Mimari (kısaca)

1. **Kaynaklar** (Coinbase ya da simülatör) ham veriyi tek tip bir `Tick`'e çevirir; arayüz yalnızca `TickSource`
   arayüzünü bilir.
2. **`TickBuffer`** her parite için yalnızca en son tick'i tutar ve tek bir `requestAnimationFrame` planlar.
3. Tarayıcı çizmeden hemen önce toplu veri **`applyTicks`** ile store'a **tek seferde** yazılır; değişmeyen satırlar
   aynı nesne kimliğini korur.
4. Her **satır** yalnızca kendi paritesine abonedir; değişmeyen satır render edilmez.
5. **Emir defteri** kendi soketini kullanır (`level2_batch` + `heartbeat`); tüm seviyeler sıralı dizilerde tutulur,
   panel yalnızca görünen ilk 10 seviye değiştiğinde çizilir.
6. **Detay paneli** geçmişi Coinbase REST'ten alır (CORS'a izin veriyor), son noktayı canlı fiyatla günceller.

Şema ve dosya yapısı için [Architecture](#architecture).

### Öne çıkan kararlar

- **Sınırda ayrıştır, asla hata fırlatma:** bozuk mesajlar reddedilir ve sayılır; içeride kimse kötü veriye karşı savunma yapmaz.
- **Birleştir + kare başına bir kez güncelle:** ekran saniyede ~60 durum gösterebilir; ara değerler hiç çizilmez
  (son fiyat listesi için doğru, işlem işlem geçmiş için yanlış olurdu).
- **Naif sürümü kayırmayan simülatör:** her mesaj ayrı bir görev olarak gelir, böylece React'in otomatik toplu güncellemesi naif sürümü olduğundan iyi göstermez.
- **Yeniden bağlanma ayrı ve test edilebilir bir durum makinesi:** eşit jitter'lı geri çekilme; deneme sayacı `open`'da değil
  ilk *mesajda* sıfırlanır; kurucu hata fırlatsa bile (örneğin CSP) yeniden dener.
- **Emir defteri için `level2_batch`:** `level2` kanalı artık kimlik doğrulama istiyor; `level2_batch` herkese açık ve demo ücretsiz kalıyor.
- **Veri canlı değilse söyle:** bayatlık bağlantı düzeyinde ölçülür (az işlem gören bir parite bayat değildir, sadece sessizdir);
  hata durumunda grafik sıfırlarla doldurulmaz, gerçek hata gösterilir.
- **Ölçümü React'in dışında tut:** sayaçlar React state'inde olsaydı, ölçmek render'a sebep olurdu.

Her kararın gerekçesi ve bedeli: [Design decisions](#design-decisions).

### Ne öğrendik (kısaca)

1. **Naif sürüm hızlı dizüstünde "çalışıyordu":** FPS de gecikme de sorunu göstermedi; ana iş parçacığı metriği eklenince boşa harcanan iş ortaya çıktı.
2. **İlk ölçüm, optimizasyonun gecikmeyi kötüleştirdiğini söyledi:** hata kodda değil, ölçüm aracındaydı (bitiş noktası bir kare geç sayılıyordu).
3. **Aynı kod bir saat arayla çok farklı ölçüldü:** bu yüzden sürümler hep aynı oturumda, dönüşümlü ölçülüyor ve aralık raporlanıyor.
4. **Ders kitabı çözümü önce ters tepti:** opacity'ye geçmek 80 katmanla yavaşlattı; katman sayısını 20'ye indirmek çözdü.

### Yerelde çalıştırma

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 168 birim testi (Vitest)
npm run test:live    # isteğe bağlı: emir defterini canlı Coinbase ile karşılaştırır (ağ gerekir)
npm run typecheck && npm run lint
npm run build && npm start
```

### Sınırlamalar ve sonraki adımlar

- 6× CPU'da BTC emir defterine geçiş bir kez 66–83 ms'lik kare kaybettiriyor; snapshot ayrıştırması bir Web Worker'a taşınabilir.
- Coinbase gecikmesi `onmessage`'dan ölçülüyor; ağ ve tarayıcı içi bekleme görünmüyor. Bu yüzden önce/sonra karşılaştırması simülatörle yapıldı.
- 20 satır sanallaştırma gerektirmez; binlerce satır gerektirirdi.
- İzleme listesinin genel 10 saniyelik bekçisi, emir defterinin kullandığı `heartbeat` kanalıyla daha sıkı hâle getirilebilir.
