/**
 * LIVE check (needs network, not part of `npm test`): run with `npm run test:live`.
 *
 * Maintains an order book from Coinbase's public `level2_batch` feed for 15 s, then takes a
 * fresh snapshot on a second connection and compares both books at the same exchange time.
 * The top levels churn every few ms, so the comparison targets levels 0.5–5% away from mid:
 * they change slowly, so a logic bug (e.g. missed deletes) would show up as accumulated garbage.
 *
 *   PRODUCT=SOL-USD npm run test:live
 */
import { expect, it } from "vitest";
import { OrderBook } from "../../src/lib/book/order-book";
import { parseBookMessage } from "../../src/lib/book/parse-book";
import type { Level } from "../../src/lib/book/sorted-levels";

const PRODUCT = process.env.PRODUCT ?? "BTC-USD";
const URL = "wss://ws-feed.exchange.coinbase.com";
const subscribe = JSON.stringify({ type: "subscribe", product_ids: [PRODUCT], channels: ["level2_batch"] });

/** Levels between 0.5% and 5% away from mid: they change slowly, so a logic bug (e.g. missed deletes) shows up as accumulated garbage there. */
function band(book: OrderBook, mid: number): Set<string> {
  const out = new Set<string>();
  for (const l of [...book.bids.top(1e6), ...book.asks.top(1e6)] as Level[]) {
    const d = Math.abs(l.price - mid) / mid;
    if (d >= 0.005 && d <= 0.05) out.add(`${l.price}@${l.size}`);
  }
  return out;
}

it(`maintained ${PRODUCT} book matches a fresh snapshot at the same exchange time`, async () => {
  const book = new OrderBook(PRODUCT);
  const pending: { time: number; apply: () => void }[] = [];
  let lastAppliedTime = 0, updates = 0, invalid = 0;
  const ws1 = new WebSocket(URL);
  ws1.onopen = () => ws1.send(subscribe);
  ws1.onmessage = (e) => {
    const raw = JSON.parse(e.data);
    const m = parseBookMessage(e.data);
    if (m.kind === "invalid") invalid++;
    if (m.kind === "snapshot") book.applySnapshot(m.snapshot);
    if (m.kind === "update") pending.push({ time: Date.parse(raw.time), apply: () => { book.applyUpdate(m.update); updates++; } });
  };
  // Apply everything for 15 s.
  const drain = (until: number) => { while (pending.length && pending[0]!.time <= until) { const p = pending.shift()!; p.apply(); lastAppliedTime = p.time; } };
  const t0 = Date.now();
  while (Date.now() - t0 < 15_000) { drain(Infinity); await new Promise((r) => setTimeout(r, 20)); }

  // Fresh snapshot on a second connection; note its exchange time.
  const fresh = new OrderBook(PRODUCT);
  const snapTime = await new Promise<number>((resolve) => {
    const ws2 = new WebSocket(URL);
    ws2.onopen = () => ws2.send(subscribe);
    ws2.onmessage = (e) => {
      const raw = JSON.parse(e.data);
      const m = parseBookMessage(e.data);
      if (m.kind === "snapshot") { fresh.applySnapshot(m.snapshot); ws2.close(); resolve(Date.parse(raw.time)); }
    };
  });
  // Bring ws1's book to exactly the snapshot's exchange time (wait until updates past it have arrived).
  while (!pending.some((p) => p.time > snapTime)) await new Promise((r) => setTimeout(r, 10));
  drain(snapTime);
  ws1.close();

  const mid = ((fresh.bids.best()?.price ?? 0) + (fresh.asks.best()?.price ?? 0)) / 2;
  const a = band(book, mid), b = band(fresh, mid);
  const both = [...a].filter((x) => b.has(x)).length;
  const report = {
    product: PRODUCT, updatesApplied: updates, invalid,
    alignment: { snapshotTime: new Date(snapTime).toISOString(), lastAppliedUpdate: new Date(lastAppliedTime).toISOString() },
    best: { maintained: [book.bids.best()?.priceText, book.asks.best()?.priceText], fresh: [fresh.bids.best()?.priceText, fresh.asks.best()?.priceText] },
    depth: { maintained: book.view(0).depth, fresh: fresh.view(0).depth },
    band05to5pct: { maintained: a.size, fresh: b.size, identical: both, onlyMaintained: a.size - both, onlyFresh: b.size - both, matchPct: +(100 * both / Math.max(a.size, b.size)).toFixed(2) },
  };
  console.log(JSON.stringify(report, null, 1));
  expect(invalid).toBe(0);
  expect(report.band05to5pct.matchPct).toBeGreaterThan(99);
}, 60_000);
