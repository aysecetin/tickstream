import {
  ReconnectingSocket,
  type ReconnectingSocketOptions,
} from "@/lib/net/reconnecting-socket";
import { parseFeedMessage } from "./parse";
import type { TickSource, TickSourceHandlers } from "./source";

export const COINBASE_WS_URL = "wss://ws-feed.exchange.coinbase.com";

/** Test/config overrides passed through to ReconnectingSocket. */
export type CoinbaseFeedOptions = Partial<
  Pick<ReconnectingSocketOptions, "url" | "backoff" | "staleAfterMs" | "createSocket" | "now">
>;

/**
 * Coinbase Exchange public ticker stream.
 * Connection management (reconnection, backoff, watchdog) is ReconnectingSocket's job;
 * only two Coinbase-specific jobs remain here: send the subscription on every (re)connect
 * and parse incoming messages.
 */
export class CoinbaseFeed implements TickSource {
  private readonly socket: ReconnectingSocket;

  constructor(
    productIds: readonly string[],
    handlers: TickSourceHandlers,
    options: CoinbaseFeedOptions = {},
  ) {
    this.socket = new ReconnectingSocket({
      ...options,
      url: options.url ?? COINBASE_WS_URL,

      // A new connection doesn't remember the old subscription: send it again every time.
      onOpen: (send) =>
        send(JSON.stringify({ type: "subscribe", product_ids: productIds, channels: ["ticker"] })),

      onMessage: (data) => {
        // Capture arrival time as early as possible: the starting point for latency.
        const msg = parseFeedMessage(data, performance.now());
        switch (msg.kind) {
          case "tick":
            handlers.onTick(msg.tick);
            break;
          case "error":
            handlers.onError?.(msg.message);
            break;
          case "invalid":
            handlers.onInvalid?.(msg.reason);
            break;
          case "subscriptions":
          case "ignored":
            break;
          default: {
            // If a new kind is added to FeedMessage and not handled here,
            // this line fails to compile (exhaustiveness check).
            const unreachable: never = msg;
            void unreachable;
          }
        }
      },

      onStatus: handlers.onStatus,
    });
  }

  start(): void {
    this.socket.start();
  }

  stop(): void {
    this.socket.stop();
  }

  simulateDrop(): void {
    this.socket.simulateDrop();
  }

  retryNow(): void {
    this.socket.retryNow();
  }
}
