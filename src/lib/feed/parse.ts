import type { FeedMessage, Tick } from "./types";

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Coinbase sends numbers as strings ("97123.45").
 * Watch out: Number("") === 0 and Number(" ") === 0, so empty strings are
 * rejected explicitly; otherwise a missing price would show up as 0.
 */
function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Computes the 24h change %; returns 0 when open is 0 (avoids division by zero). */
export function changePct(price: number, open24h: number): number {
  return open24h > 0 ? ((price - open24h) / open24h) * 100 : 0;
}

function parseTicker(msg: JsonObject, receivedAt: number): FeedMessage {
  const productId = msg.product_id;
  if (typeof productId !== "string" || productId === "") {
    return { kind: "invalid", reason: "ticker: missing product_id" };
  }

  const price = toFiniteNumber(msg.price);
  const open24h = toFiniteNumber(msg.open_24h);
  const volume24h = toFiniteNumber(msg.volume_24h);
  if (price === null || open24h === null || volume24h === null) {
    return { kind: "invalid", reason: `ticker ${productId}: bad numeric field` };
  }

  // If time is missing or unparseable, fall back to "now" rather than drop the tick:
  // the price is still valid, only latency against the exchange can't be measured.
  const parsedTime = typeof msg.time === "string" ? Date.parse(msg.time) : NaN;
  const exchangeTime = Number.isFinite(parsedTime) ? parsedTime : Date.now();

  const tick: Tick = {
    productId,
    price,
    open24h,
    changePct24h: changePct(price, open24h),
    volume24h,
    exchangeTime,
    receivedAt,
  };
  return { kind: "tick", tick };
}

/**
 * Turns raw text from the WebSocket into a typed message.
 * Pure function: no side effects, never throws. That keeps it easy to test,
 * and one broken message can't take the stream down.
 *
 * @param raw        Data from event.data
 * @param receivedAt When the message arrived (performance.now()); passed in by
 *                   the caller so the function stays pure and tests are deterministic.
 */
export function parseFeedMessage(raw: unknown, receivedAt: number): FeedMessage {
  if (typeof raw !== "string") {
    return { kind: "invalid", reason: "non-text frame" };
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { kind: "invalid", reason: "malformed JSON" };
  }

  if (!isObject(data) || typeof data.type !== "string") {
    return { kind: "invalid", reason: "missing type" };
  }

  switch (data.type) {
    case "ticker":
      return parseTicker(data, receivedAt);

    case "subscriptions": {
      // Shape: { channels: [{ name: "ticker", product_ids: ["BTC-USD", ...] }] }
      const channels = Array.isArray(data.channels) ? data.channels : [];
      const productIds = channels.flatMap((ch) =>
        isObject(ch) && Array.isArray(ch.product_ids)
          ? ch.product_ids.filter((id): id is string => typeof id === "string")
          : [],
      );
      return { kind: "subscriptions", productIds };
    }

    case "error": {
      const message =
        typeof data.message === "string" ? data.message : "unknown error";
      const reason = typeof data.reason === "string" ? `: ${data.reason}` : "";
      return { kind: "error", message: message + reason };
    }

    default:
      return { kind: "ignored", type: data.type };
  }
}
