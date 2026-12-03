import { parseFeedMessage } from "./parse";
import type { TickSource, TickSourceHandlers } from "./source";

export const COINBASE_WS_URL = "wss://ws-feed.exchange.coinbase.com";

/**
 * Coinbase Exchange public ticker stream.
 * Plain TypeScript class with no React dependency: easy to test and
 * to extend with reconnection (step 6).
 *
 * NOTE: no reconnection yet; when the connection drops it stays "closed".
 */
export class CoinbaseFeed implements TickSource {
  private ws: WebSocket | null = null;
  private readonly productIds: readonly string[];
  private readonly handlers: TickSourceHandlers;
  private readonly url: string;

  constructor(
    productIds: readonly string[],
    handlers: TickSourceHandlers,
    url: string = COINBASE_WS_URL,
  ) {
    this.productIds = productIds;
    this.handlers = handlers;
    this.url = url;
  }

  start(): void {
    if (this.ws) return; // already running; calling twice must not open a second socket

    const ws = new WebSocket(this.url);
    this.ws = ws;
    this.handlers.onStatus("connecting");

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: "subscribe",
          product_ids: this.productIds,
          channels: ["ticker"],
        }),
      );
      this.handlers.onStatus("open");
    };

    ws.onmessage = (event: MessageEvent) => {
      // Capture arrival time as early as possible: the starting point for latency.
      const receivedAt = performance.now();
      const msg = parseFeedMessage(event.data, receivedAt);

      switch (msg.kind) {
        case "tick":
          this.handlers.onTick(msg.tick);
          break;
        case "error":
          this.handlers.onError?.(msg.message);
          break;
        case "subscriptions":
        case "ignored":
        case "invalid": // will be counted in step 4
          break;
        default: {
          // If a new kind is added to FeedMessage and not handled here,
          // this line fails to compile (exhaustiveness check).
          const unreachable: never = msg;
          void unreachable;
        }
      }
    };

    // A close event always follows an error; status is handled there.
    ws.onclose = () => {
      // If stop() already cleaned up, this event belongs to an old socket: ignore it.
      if (this.ws !== ws) return;
      this.ws = null;
      this.handlers.onStatus("closed");
    };
  }

  stop(): void {
    const ws = this.ws;
    if (!ws) return;
    this.ws = null;
    // Detach handlers first: no messages may arrive after close.
    ws.onopen = ws.onmessage = ws.onclose = null;
    ws.close();
    this.handlers.onStatus("closed");
  }
}
