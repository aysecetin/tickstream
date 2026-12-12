import { describe, expect, it } from "vitest";
import {
  buildLinePath,
  candlesUrl,
  CHART_RANGES,
  DEFAULT_RANGE,
  loadCandles,
  MAX_POINTS,
  mergeLivePrice,
  parseCandles,
  type PricePoint,
  rangeWindow,
} from "./candles";

describe("parseCandles", () => {
  it("keeps time + close, sorts oldest first, drops duplicates and bad rows", () => {
    const json = [
      [600, 1, 2, 1, 12, 5],
      [300, 1, 2, 1, 11, 5],
      [300, 1, 2, 1, 99, 5], // duplicate time
      ["x", 1, 2, 1, 10, 5],
      [900, 1, 2, 1, -1, 5],
      [0, 1, 2],
      null,
    ];
    expect(parseCandles(json)).toEqual([
      { t: 300, close: 11 },
      { t: 600, close: 12 },
    ]);
  });

  it("returns null for a non-array payload (e.g. an error object)", () => {
    expect(parseCandles({ message: "NotFound" })).toBeNull();
    expect(parseCandles(null)).toBeNull();
  });

  it("empty array → empty series (not null: the request worked, there's just no data)", () => {
    expect(parseCandles([])).toEqual([]);
  });

  it("caps at MAX_POINTS, keeping the newest", () => {
    const json = Array.from({ length: MAX_POINTS + 5 }, (_, i) => [i * 300, 1, 1, 1, i + 1, 1]);
    const points = parseCandles(json)!;
    expect(points).toHaveLength(MAX_POINTS);
    expect(points.at(-1)!.close).toBe(MAX_POINTS + 5);
  });

  it("builds an encoded URL", () => {
    expect(candlesUrl("BTC-USD")).toBe("https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=300");
  });
});

describe("mergeLivePrice", () => {
  const base: PricePoint[] = [
    { t: 0, close: 10 },
    { t: 300, close: 11 },
  ];

  it("same bucket: replaces the last close", () => {
    expect(mergeLivePrice(base, 12, 400_000)).toEqual([
      { t: 0, close: 10 },
      { t: 300, close: 12 },
    ]);
  });

  it("same bucket, same price: same array (no re-render)", () => {
    expect(mergeLivePrice(base, 11, 400_000)).toBe(base);
  });

  it("new bucket: appends", () => {
    expect(mergeLivePrice(base, 13, 650_000).at(-1)).toEqual({ t: 600, close: 13 });
  });

  it("late tick from an older bucket and invalid prices are ignored", () => {
    expect(mergeLivePrice(base, 13, 100_000)).toBe(base);
    expect(mergeLivePrice(base, Number.NaN, 400_000)).toBe(base);
    expect(mergeLivePrice(base, 0, 400_000)).toBe(base);
  });

  it("empty series: starts one", () => {
    expect(mergeLivePrice([], 5, 300_000)).toEqual([{ t: 300, close: 5 }]);
  });

  it("keeps the window at MAX_POINTS", () => {
    const full = Array.from({ length: MAX_POINTS }, (_, i) => ({ t: i * 300, close: 1 }));
    const next = mergeLivePrice(full, 2, MAX_POINTS * 300 * 1000);
    expect(next).toHaveLength(MAX_POINTS);
    expect(next[0]?.t).toBe(300);
  });
});

describe("buildLinePath", () => {
  it("maps min to the bottom and max to the top, x by time", () => {
    const p = buildLinePath(
      [
        { t: 0, close: 10 },
        { t: 100, close: 20 },
      ],
      100,
      50,
      0,
    );
    expect(p.d).toBe("M0.0 50.0L100.0 0.0");
    expect([p.min, p.max, p.lastX, p.lastY]).toEqual([10, 20, 100, 0]);
  });

  it("flat series is drawn in the middle", () => {
    const p = buildLinePath(
      [
        { t: 0, close: 5 },
        { t: 1, close: 5 },
      ],
      10,
      40,
    );
    expect(p.d).toBe("M0.0 20.0L10.0 20.0");
  });

  it("fewer than 2 points: no path", () => {
    expect(buildLinePath([{ t: 0, close: 5 }], 10, 10).d).toBe("");
    expect(buildLinePath([], 10, 10).d).toBe("");
  });
});

describe("loadCandles (HTTP states)", () => {
  const respond = (body: unknown, status = 200) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("success → ready with parsed points", async () => {
    const r = await loadCandles("BTC-USD", undefined, respond([[300, 1, 2, 1, 5, 1]]));
    expect(r).toEqual({ status: "ready", points: [{ t: 300, close: 5 }] });
  });

  it("empty list → ready with no points (the UI shows 'no trades', not an error)", async () => {
    expect(await loadCandles("BTC-USD", undefined, respond([]))).toEqual({ status: "ready", points: [] });
  });

  it("HTTP error → error with the status, never zero-filled data", async () => {
    expect(await loadCandles("BTC-USD", undefined, respond({ message: "NotFound" }, 404))).toEqual({
      status: "error",
      message: "Coinbase returned HTTP 404",
    });
  });

  it("unexpected payload or invalid JSON → error", async () => {
    expect((await loadCandles("X", undefined, respond({ message: "?" }))).status).toBe("error");
    const notJson = (async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch;
    expect((await loadCandles("X", undefined, notJson)).status).toBe("error");
  });

  it("network failure → 'Network error'", async () => {
    const offline = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await loadCandles("X", undefined, offline)).toEqual({ status: "error", message: "Network error" });
  });

  it("abort is rethrown, so a stale request can't set state", async () => {
    const controller = new AbortController();
    const slow = ((_: string, init?: RequestInit) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
      )) as unknown as typeof fetch;
    const p = loadCandles("X", controller.signal, slow);
    controller.abort();
    await expect(p).rejects.toThrow("aborted");
  });
});

describe("chart ranges", () => {
  // Coinbase's accepted candle sizes, and its cap per request.
  const ALLOWED_GRANULARITIES = [60, 300, 900, 3600, 21_600, 86_400];

  it("every range is one valid request: an accepted candle size and at most 300 candles", () => {
    for (const r of CHART_RANGES) {
      expect(ALLOWED_GRANULARITIES).toContain(r.granularity);
      expect(r.points).toBeLessThanOrEqual(MAX_POINTS);
    }
    expect(new Set(CHART_RANGES.map((r) => r.id)).size).toBe(CHART_RANGES.length);
  });

  it("covers 1 hour, 24 hours, 7, 30 and 90 days; the default is 24 hours", () => {
    const hours = CHART_RANGES.map((r) => (r.granularity * r.points) / 3600);
    expect(hours).toEqual([1, 24, 168, 720, 2160]);
    expect(DEFAULT_RANGE.id).toBe("24H");
  });

  it("the request window ends now and goes back exactly points × granularity", () => {
    const week = CHART_RANGES.find((r) => r.id === "1W")!;
    expect(rangeWindow(week, 1_800_000_000_500)).toEqual({ endSec: 1_800_000_000, startSec: 1_800_000_000 - 7 * 86_400 });
  });

  it("puts the window in the URL as ISO times; without one the URL is unchanged", () => {
    expect(candlesUrl("BTC-USD", 3600, { startSec: 0, endSec: 3600 })).toBe(
      "https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=3600&start=1970-01-01T00%3A00%3A00.000Z&end=1970-01-01T01%3A00%3A00.000Z",
    );
  });

  it("loadCandles asks for the range's candle size and window", async () => {
    let url = "";
    const spy = (async (u: string) => {
      url = u;
      return new Response("[]");
    }) as unknown as typeof fetch;
    await loadCandles("ETH-USD", undefined, spy, CHART_RANGES.find((r) => r.id === "1M")!);
    expect(url).toContain("/ETH-USD/candles?granularity=21600&start=");
    expect(url).toContain("&end=");
  });

  it("the live window slides at the range's own length, not at 300", () => {
    const full = Array.from({ length: 60 }, (_, i) => ({ t: i * 60, close: 1 }));
    const next = mergeLivePrice(full, 2, 60 * 60 * 1000, 60, 60);
    expect(next).toHaveLength(60);
    expect(next[0]?.t).toBe(60);
    expect(next.at(-1)).toEqual({ t: 3600, close: 2 });
  });

  it("parseCandles keeps only the newest `maxPoints`", () => {
    const json = Array.from({ length: 100 }, (_, i) => [i * 60, 1, 1, 1, i + 1, 1]);
    expect(parseCandles(json, 60)).toHaveLength(60);
    expect(parseCandles(json, 60)!.at(-1)!.close).toBe(100);
  });
});
