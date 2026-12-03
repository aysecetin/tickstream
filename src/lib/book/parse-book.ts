import type { BookChange, BookSnapshot, BookUpdate } from "./order-book";

export type BookMessage =
  | { kind: "snapshot"; snapshot: BookSnapshot }
  | { kind: "update"; update: BookUpdate }
  | { kind: "subscriptions" }
  | { kind: "error"; message: string }
  | { kind: "ignored"; type: string }
  /** Malformed: the caller must treat the book as out of sync. */
  | { kind: "invalid"; reason: string };

type JsonObject = Record<string, unknown>;

function isObject(v: unknown): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isPair(v: unknown): v is [string, string] {
  return Array.isArray(v) && v.length >= 2 && typeof v[0] === "string" && typeof v[1] === "string";
}

function isChange(v: unknown): v is BookChange {
  return (
    Array.isArray(v) &&
    v.length >= 3 &&
    (v[0] === "buy" || v[0] === "sell") &&
    typeof v[1] === "string" &&
    typeof v[2] === "string"
  );
}

/**
 * Parses a Coinbase `level2_batch` message. Pure and never throws.
 *
 * Structure is validated strictly: if ANY entry is malformed the whole message is "invalid".
 * Skipping one bad change and applying the rest would leave a level silently wrong, and with
 * no sequence numbers we'd never notice. Invalid → the caller resyncs.
 * Numeric content (e.g. "abc" as a size) is validated later, per level, by SortedLevels.
 */
export function parseBookMessage(raw: unknown): BookMessage {
  if (typeof raw !== "string") return { kind: "invalid", reason: "non-text frame" };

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
    case "snapshot": {
      const { product_id: productId, bids, asks } = data;
      if (
        typeof productId !== "string" ||
        !Array.isArray(bids) ||
        !Array.isArray(asks) ||
        !bids.every(isPair) ||
        !asks.every(isPair)
      ) {
        return { kind: "invalid", reason: "snapshot: bad structure" };
      }
      return { kind: "snapshot", snapshot: { productId, bids, asks } };
    }

    case "l2update": {
      const { product_id: productId, changes } = data;
      if (typeof productId !== "string" || !Array.isArray(changes) || !changes.every(isChange)) {
        return { kind: "invalid", reason: "l2update: bad structure" };
      }
      return { kind: "update", update: { productId, changes } };
    }

    case "subscriptions":
      return { kind: "subscriptions" };

    case "error": {
      const message = typeof data.message === "string" ? data.message : "unknown error";
      const reason = typeof data.reason === "string" ? `: ${data.reason}` : "";
      return { kind: "error", message: message + reason };
    }

    default:
      return { kind: "ignored", type: data.type };
  }
}
