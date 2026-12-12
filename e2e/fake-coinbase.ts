import type { Page, WebSocketRoute } from "@playwright/test";

/**
 * A stand-in for Coinbase's public endpoints, so end-to-end tests are deterministic and never
 * touch the network: the WebSocket feed (ticker + level2_batch + heartbeat) and REST candles.
 *
 * It speaks just enough of the protocol for the app: it answers `subscribe` messages, streams
 * ticker messages for every subscribed pair, sends a fixed order book snapshot, and lets a test
 * cut the connection or refuse new ones to exercise reconnect and stale-data handling.
 */

const WS_URL = "wss://ws-feed.exchange.coinbase.com";
const CANDLES_URL = /https:\/\/api\.exchange\.coinbase\.com\/products\/[^/]+\/candles.*/;

/** Reference prices; anything not listed trades at $10. */
export const PRICES: Record<string, number> = {
  "BTC-USD": 50_000,
  "ETH-USD": 2_500,
  "SOL-USD": 150,
};

const priceOf = (productId: string) => PRICES[productId] ?? 10;

const TICK_INTERVAL_MS = 100;
const HEARTBEAT_INTERVAL_MS = 1_000;

/** Levels per side in a deep book: about the size of the real BTC-USD book (~34,000 levels, ~890 KB). */
export const DEEP_LEVELS_PER_SIDE = 17_000;

/**
 * Default: 20 levels a side around the reference price, 1 coin each, 0.05% apart.
 * Deep: DEEP_LEVELS_PER_SIDE levels a side, one cent apart, with realistic odd sizes, so the
 * snapshot costs what a real BTC switch costs to send, parse and build.
 */
export function bookSnapshot(productId: string, deep = false) {
  const mid = priceOf(productId);
  if (!deep) {
    const step = mid * 0.0005;
    const level = (price: number) => [price.toFixed(2), "1"];
    return {
      type: "snapshot",
      product_id: productId,
      bids: Array.from({ length: 20 }, (_, i) => level(mid - step * (i + 1))),
      asks: Array.from({ length: 20 }, (_, i) => level(mid + step * (i + 1))),
    };
  }
  const size = (i: number) => (((i * 7919) % 100_000) / 1e6 + 0.0001).toFixed(8);
  return {
    type: "snapshot",
    product_id: productId,
    bids: Array.from({ length: DEEP_LEVELS_PER_SIDE }, (_, i) => [(mid - 0.01 * (i + 1)).toFixed(2), size(i)]),
    asks: Array.from({ length: DEEP_LEVELS_PER_SIDE }, (_, i) => [(mid + 0.01 * (i + 1)).toFixed(2), size(i + 1)]),
  };
}

export interface FakeCoinbaseOptions {
  /** Pairs whose order book snapshot is deep (see bookSnapshot). */
  deepBooks?: readonly string[];
}

function ticker(productId: string, seq: number, pinned?: number) {
  const ref = priceOf(productId);
  // A small wiggle so prices move (row flashes, live chart point), always within ±0.1%.
  const price = pinned ?? ref * (1 + 0.001 * Math.sin(seq / 5));
  return {
    type: "ticker",
    product_id: productId,
    price: price.toFixed(2),
    open_24h: (ref * 0.98).toFixed(2),
    volume_24h: "1234.5",
    time: new Date().toISOString(),
  };
}

export interface FakeCoinbase {
  /** Close every open socket from the server side, like a network drop. */
  dropAll(): void;
  /** While false, new connections are closed as soon as they open. */
  setAccepting(accepting: boolean): void;
  /** Pin a pair's ticker price (no wiggle) from the next tick on. */
  setPrice(productId: string, price: number): void;
  /** Number of sockets currently open. */
  openCount(): number;
  /** Candle requests the app made, oldest first (pair, candle size in seconds, candles returned). */
  candleRequests(): readonly { productId: string; granularity: number; count: number }[];
}

export async function installFakeCoinbase(page: Page, options: FakeCoinbaseOptions = {}): Promise<FakeCoinbase> {
  const deep = new Set(options.deepBooks ?? []);
  const open = new Set<WebSocketRoute>();
  let accepting = true;
  const pinned = new Map<string, number>();
  const requestedCandles: { productId: string; granularity: number; count: number }[] = [];

  await page.route(CANDLES_URL, (route) => {
    // Candles ending now, newest first: [time, low, high, open, close, volume]. Honors the
    // requested candle size and start/end like Coinbase does, capped at 300 per request.
    const url = new URL(route.request().url());
    const productId = decodeURIComponent(url.pathname.split("/")[2] ?? "");
    const ref = priceOf(productId);
    const granularity = Number(url.searchParams.get("granularity") ?? 300);
    const startMs = Date.parse(url.searchParams.get("start") ?? "");
    const endMs = Date.parse(url.searchParams.get("end") ?? "");
    const end = Math.floor((Number.isNaN(endMs) ? Date.now() : endMs) / 1000 / granularity) * granularity;
    const count = Number.isNaN(startMs) ? 300 : Math.min(300, Math.floor((end - startMs / 1000) / granularity) + 1);
    requestedCandles.push({ productId, granularity, count });
    const body = Array.from({ length: count }, (_, i) => {
      const close = ref * (1 + 0.01 * Math.sin(i / 20));
      return [end - i * granularity, close * 0.999, close * 1.001, close, close, 10];
    });
    return route.fulfill({ json: body });
  });

  await page.routeWebSocket(WS_URL, (ws) => {
    if (!accepting) {
      ws.close({ code: 1011, reason: "fake outage" });
      return;
    }
    open.add(ws);

    const tickerProducts = new Set<string>();
    const bookProducts = new Set<string>();
    let seq = 0;

    const tickTimer = setInterval(() => {
      seq++;
      for (const id of tickerProducts) ws.send(JSON.stringify(ticker(id, seq, pinned.get(id))));
    }, TICK_INTERVAL_MS);
    const heartbeatTimer = setInterval(() => {
      for (const id of bookProducts) {
        ws.send(JSON.stringify({ type: "heartbeat", product_id: id, time: new Date().toISOString() }));
      }
    }, HEARTBEAT_INTERVAL_MS);

    const cleanup = () => {
      clearInterval(tickTimer);
      clearInterval(heartbeatTimer);
      open.delete(ws);
    };
    ws.onClose(cleanup);

    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw)) as { type: string; product_ids: string[]; channels: string[] };
      const isBook = msg.channels.includes("level2_batch");
      const target = isBook ? bookProducts : tickerProducts;
      if (msg.type === "unsubscribe") {
        for (const id of msg.product_ids) target.delete(id);
        return;
      }
      if (msg.type !== "subscribe") return;
      for (const id of msg.product_ids) target.add(id);
      ws.send(
        JSON.stringify({
          type: "subscriptions",
          channels: msg.channels.map((name) => ({ name, product_ids: msg.product_ids })),
        }),
      );
      if (isBook) {
        for (const id of msg.product_ids) ws.send(JSON.stringify(bookSnapshot(id, deep.has(id))));
      }
    });
  });

  return {
    candleRequests: () => requestedCandles,
    setPrice(productId, price) {
      pinned.set(productId, price);
    },
    dropAll() {
      for (const ws of [...open]) {
        open.delete(ws);
        void ws.close({ code: 1011, reason: "fake drop" });
      }
    },
    setAccepting(next) {
      accepting = next;
    },
    openCount: () => open.size,
  };
}
