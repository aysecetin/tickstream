# Demo video (1–2 min)

Production build or the live URL, desktop width, browser zoom 100%, performance panel visible.
Record at 60 fps (macOS: ⇧⌘5). No narration needed; the captions below can be added as text overlays.

| Time | Do | Caption / point to make |
|---|---|---|
| 0:00–0:10 | Open the page; badge turns **Live**, 20 rows fill in. | "Live Coinbase data, 20 pairs, free public WebSocket." |
| 0:10–0:25 | Click **ETH**, then press ↓ ↓ ↑ with the keyboard. | "Selection drives the detail panel and the order book; keyboard works too." |
| 0:25–0:45 | Point at the chart, then the order book (depth bars, spread). Switch back to **BTC**. | "History from REST, last point moves live. Order book: ~34,000 levels kept, top 10 rendered only when they change." |
| 0:45–1:05 | Switch to **Simulator**; drag the rate to **1000 msg/s**. Point at FPS, latency, renders/message, coalesced/s. | "1000 updates per second, still 60 FPS. Most updates are coalesced: you can't see 1000 frames a second anyway." Note the "Simulated data" banner and that the book and chart hide. |
| 1:05–1:20 | Back to **Coinbase (live)**; press **Drop connection**. | "Connection drops: prices dim, badge counts down, then it reconnects and resubscribes on its own." |
| 1:20–1:30 | End on the README "Case study in one screen" table. | "Naive vs. shipped, measured on a 6× slowed CPU: 9 FPS → 60 FPS." |

Tips:
- Close other tabs and keep the recording tab in the foreground (hidden tabs throttle rendering).
- If Coinbase is slow to connect, the "Can't reach Coinbase" notice appears after 5 s. That's a
  feature too, but re-record for the main take.
