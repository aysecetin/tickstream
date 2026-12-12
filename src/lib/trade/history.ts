/**
 * Trade history export: the simulated orders as a CSV file. Pure functions, no React, no store.
 *
 * Format: RFC 4180 (comma separated, CRLF line ends, quotes doubled inside quoted cells),
 * UTF-8, times in UTC ISO 8601, plain numbers with a dot decimal and no thousands separator,
 * so any spreadsheet or script reads the same values back.
 */
import type { TradeSide } from "./fill";

export interface HistoryOrder {
  id: number;
  productId: string;
  side: TradeSide;
  base: number;
  quote: number;
  avgPrice: number;
  at: number;
  realized?: number | null;
  type?: "limit";
}

export const CSV_HEADER = [
  "time_utc",
  "pair",
  "side",
  "amount",
  "coin",
  "avg_price_usd",
  "total_usd",
  "realized_pnl_usd",
  "order_type",
] as const;

/** Up to `decimals` places, trailing zeros dropped: 0.02000000 → "0.02", 1e-9 → "0". */
function plain(n: number, decimals: number): string {
  if (!Number.isFinite(n)) return "";
  const fixed = n.toFixed(decimals);
  const trimmed = fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
  return trimmed === "-0" ? "0" : trimmed;
}

const usd = (n: number) => plain(n, 2);

/**
 * Quotes a text cell when it has to be, and stops spreadsheets from running it as a formula
 * (a cell starting with = + - @ is one in Excel and Sheets). Pairs come from Coinbase, not the
 * user, but a saved account could have been edited by hand.
 */
export function csvCell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Realized P&L cell: empty for a buy, the amount for a sell, "unknown" when it can't be known. */
function realizedCell(o: HistoryOrder): string {
  if (o.side === "buy") return "";
  if (o.realized === undefined || o.realized === null) return "unknown";
  return usd(o.realized);
}

export function orderToRow(o: HistoryOrder): string[] {
  const coin = o.productId.split("-")[0] ?? o.productId;
  return [
    new Date(o.at).toISOString(),
    csvCell(o.productId),
    o.side,
    plain(o.base, 8),
    csvCell(coin),
    plain(o.avgPrice, 8),
    usd(o.quote),
    realizedCell(o),
    o.type ?? "market",
  ];
}

/** The whole file, header first, orders in the order given (newest first in the store). */
export function ordersToCsv(orders: readonly HistoryOrder[]): string {
  const lines = [CSV_HEADER.join(","), ...orders.map((o) => orderToRow(o).join(","))];
  return `${lines.join("\r\n")}\r\n`;
}

/** "tickstream-trades-2026-12-09.csv" (local date: the day the user sees). */
export function csvFileName(now: Date, pair?: string): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const scope = pair ? `-${pair.replace(/[^A-Za-z0-9-]/g, "")}` : "";
  return `tickstream-trades${scope}-${day}.csv`;
}

/** Pairs that appear in the history, alphabetical, for the filter. */
export function pairsIn(orders: readonly HistoryOrder[]): string[] {
  return [...new Set(orders.map((o) => o.productId))].sort();
}
