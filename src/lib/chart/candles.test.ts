import { describe, expect, it } from "vitest";
import { buildLinePath, candlesUrl, loadCandles, MAX_POINTS, mergeLivePrice, parseCandles, type PricePoint } from "./candles";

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
