/**
 * Price history for the detail panel: Coinbase Exchange REST candles + live ticks.
 *
 * The REST endpoint sends `Access-Control-Allow-Origin: *` (checked 2026-12-03), so the browser
 * calls it directly; no server route is needed. No API key, free.
 * Response: up to 300 rows of [time (s), low, high, open, close, volume], newest first.
 */

/** 5-minute candles: the 24-hour line's granularity. */
export const CANDLE_SECONDS = 300;
/** Coinbase returns at most 300 candles per request, whatever the range. */
export const MAX_POINTS = 300;

export type RangeId = "1H" | "24H" | "1W" | "1M" | "3M";

/**
 * A chart range: how far back, and the candle size that gets it in one request. Coinbase only
 * accepts granularities of 1 m, 5 m, 15 m, 1 h, 6 h and 1 day, and at most 300 candles per
 * request, so every range is `points` candles of `granularity` seconds (never more than 300).
 */
export interface ChartRange {
  id: RangeId;
  /** Button text. */
  label: string;
  /** Candle size in seconds. */
  granularity: number;
  /** Candles in the window: window length = points × granularity. */
  points: number;
  /** "last 24 hours": for the chart's accessible name and the empty message. */
  span: string;
  /** "5-minute": for the footnote. */
  candle: string;
}

export const CHART_RANGES: readonly ChartRange[] = [
  { id: "1H", label: "1H", granularity: 60, points: 60, span: "hour", candle: "1-minute" },
  { id: "24H", label: "24H", granularity: 300, points: 288, span: "24 hours", candle: "5-minute" },
  { id: "1W", label: "1W", granularity: 3600, points: 168, span: "7 days", candle: "hourly" },
  { id: "1M", label: "1M", granularity: 21_600, points: 120, span: "30 days", candle: "6-hour" },
  { id: "3M", label: "3M", granularity: 86_400, points: 90, span: "90 days", candle: "daily" },
];

export const DEFAULT_RANGE: ChartRange = CHART_RANGES[1]!;

export interface PricePoint {
  /** Bucket start, seconds since epoch. */
  t: number;
  /** Close price of the bucket (for the live bucket: the latest price). */
  close: number;
}

/** `window` limits the request to a time span (seconds since epoch); without it Coinbase sends the latest 300. */
export function candlesUrl(
  productId: string,
  granularity = CANDLE_SECONDS,
  window?: { startSec: number; endSec: number },
): string {
  const base = `https://api.exchange.coinbase.com/products/${encodeURIComponent(productId)}/candles?granularity=${granularity}`;
  if (!window) return base;
  const iso = (sec: number) => encodeURIComponent(new Date(sec * 1000).toISOString());
  return `${base}&start=${iso(window.startSec)}&end=${iso(window.endSec)}`;
}

/** The request window of a range ending now: exactly `points` candles back. */
export function rangeWindow(range: ChartRange, nowMs: number): { startSec: number; endSec: number } {
  const endSec = Math.floor(nowMs / 1000);
  return { startSec: endSec - range.points * range.granularity, endSec };
}

export type LoadResult =
  | { status: "ready"; points: PricePoint[] }
  | { status: "error"; message: string };

/**
 * One HTTP request → a result the UI can show, never an exception (except an abort, which the
 * caller ignores anyway). HTTP errors and unexpected payloads become an error state instead of
 * an empty or zero-filled chart. `fetchImpl` is injectable for tests.
 */
export async function loadCandles(
  productId: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  range?: ChartRange,
): Promise<LoadResult> {
  let res: Response;
  try {
    const url = range
      ? candlesUrl(productId, range.granularity, rangeWindow(range, Date.now()))
      : candlesUrl(productId);
    res = await fetchImpl(url, { signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    return { status: "error", message: "Network error" };
  }
  if (!res.ok) return { status: "error", message: `Coinbase returned HTTP ${res.status}` };
  let json: unknown;
  try {
    json = await res.json();
  } catch (err) {
    if (signal?.aborted) throw err;
    return { status: "error", message: "Unexpected response from Coinbase" };
  }
  const points = parseCandles(json, range?.points);
  return points ? { status: "ready", points } : { status: "error", message: "Unexpected response from Coinbase" };
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Parse at the boundary, never throw (same rule as the WebSocket parser).
 * Returns null if the payload isn't a candle array; skips malformed rows;
 * sorts oldest → newest and drops duplicate timestamps.
 */
export function parseCandles(json: unknown, maxPoints = MAX_POINTS): PricePoint[] | null {
  if (!Array.isArray(json)) return null;
  const points: PricePoint[] = [];
  for (const row of json) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const t = row[0];
    const close = row[4];
    if (!isNum(t) || !isNum(close) || close <= 0) continue;
    points.push({ t, close });
  }
  points.sort((a, b) => a.t - b.t);
  return points.filter((p, i) => i === 0 || p.t !== points[i - 1]?.t).slice(-maxPoints);
}

/**
 * Pure: put a live price into the series. Same bucket as the last point → replace its close
 * (returns the same array if the price is unchanged). A later bucket → append and drop the
 * oldest point past `maxPoints`, so the window slides instead of growing. Older than the last point (late tick) → ignored.
 */
export function mergeLivePrice(
  points: readonly PricePoint[],
  price: number,
  timeMs: number,
  granularity = CANDLE_SECONDS,
  maxPoints = MAX_POINTS,
): readonly PricePoint[] {
  if (!isNum(price) || price <= 0 || !isNum(timeMs)) return points;
  const t = Math.floor(timeMs / 1000 / granularity) * granularity;
  const last = points.at(-1);
  if (!last || t > last.t) return [...points, { t, close: price }].slice(-maxPoints);
  if (t < last.t) return points;
  if (last.close === price) return points;
  return [...points.slice(0, -1), { t, close: price }];
}

export interface LinePath {
  /** SVG path data ("M x y L x y …"); empty when there are fewer than 2 points. */
  d: string;
  min: number;
  max: number;
  /** Position of the last point, for the "live" dot. */
  lastX: number;
  lastY: number;
}

/**
 * Pure: points → SVG path in a width × height box (y grows downward).
 * x is by time, not by index, so a gap in the data shows as a gap in time.
 * A flat series is drawn in the middle instead of dividing by zero.
 */
export function buildLinePath(points: readonly PricePoint[], width: number, height: number, pad = 2): LinePath {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length < 2) {
    return { d: "", min: first?.close ?? 0, max: first?.close ?? 0, lastX: 0, lastY: 0 };
  }
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p.close < min) min = p.close;
    if (p.close > max) max = p.close;
  }
  const t0 = first.t;
  const tSpan = last.t - t0 || 1;
  const range = max - min;
  const h = height - pad * 2;
  const x = (t: number) => ((t - t0) / tSpan) * width;
  const y = (v: number) => (range === 0 ? height / 2 : pad + (1 - (v - min) / range) * h);
  let d = "";
  points.forEach((p, i) => {
    d += `${i === 0 ? "M" : "L"}${x(p.t).toFixed(1)} ${y(p.close).toFixed(1)}`;
  });
  return { d, min, max, lastX: x(last.t), lastY: y(last.close) };
}
