import { expect, type Page, test } from "@playwright/test";
import type { PerfSnapshot } from "../src/lib/perf/monitor";
import { installFakeCoinbase } from "./fake-coinbase";

/**
 * Performance regression guard: the simulator at 1000 msg/s, read back through the same
 * `window.__tickstreamPerf.history` the README's measurements use (scripts/measure.js).
 *
 * The hard limits are structural, so they hold on any machine: coalescing + per-row
 * subscriptions keep row renders below one per message (the naive build does 20) and nearly
 * every message gets through. Frame rate and latency depend on the CI runner, so their limits
 * only catch a collapse (the naive build at 6× CPU: ~10 FPS, 430 ms), not small drifts.
 */

const RATE = 1000;
const WARMUP_MS = 3_000;
const SAMPLES = 5;

test("1000 msg/s stays coalesced, smooth and fast", async ({ page }) => {
  test.setTimeout(60_000);
  await installFakeCoinbase(page);
  // Order book off: this guards the ticker pipeline alone, like the README's main table.
  await page.goto("/?book=0");

  await page.getByRole("radio", { name: "Simulator" }).click();
  await page.locator('input[type="range"]').fill(String(RATE));
  await expect(page.getByText(`${RATE} msg/s`)).toBeVisible();
  await page.waitForTimeout(WARMUP_MS);

  const samples = await page.evaluate(async (count) => {
    const history = window.__tickstreamPerf!.history;
    const marker = history.at(-1);
    const fresh = () => history.slice(history.indexOf(marker!) + 1);
    while (fresh().length < count) await new Promise((r) => setTimeout(r, 100));
    return fresh().slice(0, count);
  }, SAMPLES);

  const avg = (pick: (s: PerfSnapshot) => number | null) =>
    samples.reduce((sum, s) => sum + (pick(s) ?? 0), 0) / samples.length;
  const summary = {
    msgPerSec: avg((s) => s.msgPerSec),
    rendersPerMessage: avg((s) => s.rendersPerMessage),
    fps: avg((s) => s.fps),
    latencyAvgMs: avg((s) => s.latencyAvgMs),
    latencyP95Ms: avg((s) => s.latencyP95Ms),
    busyMsPerSec: avg((s) => s.busyMsPerSec),
  };
  test.info().annotations.push({ type: "perf", description: JSON.stringify(summary) });
  console.log(`perf @ ${RATE} msg/s`, summary);

  expect.soft(summary.rendersPerMessage, "row renders per message").toBeLessThan(1);
  expect.soft(summary.msgPerSec, "messages processed per second").toBeGreaterThan(RATE * 0.9);
  expect.soft(summary.fps, "frames per second").toBeGreaterThan(30);
  expect.soft(summary.latencyP95Ms, "p95 latency (ms)").toBeLessThan(100);
});

/**
 * Switching to a deep book (≈ the real BTC-USD book: 34,000 levels, ~860 KB snapshot) on a 6×
 * slowed CPU, where the main-thread build stalled one 66–83 ms frame per switch.
 *
 * The book is built in a Worker; `?bookWorker=0` builds it on the main thread. Both are
 * measured in the same run and compared, because Playwright's WebSocket mock delivers the
 * 860 KB frame through the page's own main thread: that cost is in both numbers (real
 * Coinbase frames don't pay it), so only the difference is the book's. Live Coinbase numbers
 * are in docs/measurements.md.
 */
const CPU_SLOWDOWN = 6;
const DEEP_SWITCHES = 3;
/** The Worker's median worst frame must be at least 20% below the main thread's (measured: ~40%). */
const MAX_WORKER_RATIO = 0.8;

async function worstFramesSwitchingToDeepBook(page: Page, path: string): Promise<number[]> {
  await page.goto(path);
  const bookStatus = page.getByRole("region", { name: /Order book/ }).getByRole("status");
  await expect(bookStatus).toHaveText("Live", { timeout: 20_000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
  await page.waitForTimeout(2_000);

  const deep: number[] = [];
  for (let i = 0; i < DEEP_SWITCHES * 2; i++) {
    const target = i % 2 === 0 ? "ETH-USD" : "BTC-USD";
    // A frame-gap recorder from just before the click until the new book has been live 1.5 s.
    await page.evaluate(() => {
      const w = window as unknown as { __worstFrame: number; __recording: boolean };
      w.__worstFrame = 0;
      w.__recording = true;
      let last = performance.now();
      const loop = (t: number) => {
        w.__worstFrame = Math.max(w.__worstFrame, t - last);
        last = t;
        if (w.__recording) requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });
    await page.locator(`button[data-product-id="${target}"]`).click();
    await expect(page.getByRole("heading", { name: new RegExp(`Order book ${target.replace("-", "/")}`) })).toBeVisible();
    await expect(bookStatus).toHaveText("Live", { timeout: 20_000 });
    await page.waitForTimeout(1_500);
    const worst = await page.evaluate(() => {
      const w = window as unknown as { __worstFrame: number; __recording: boolean };
      w.__recording = false;
      return w.__worstFrame;
    });
    if (target === "BTC-USD") deep.push(Math.round(worst * 10) / 10);
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  return deep;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;

test("the Worker keeps deep order book switches smoother than the main thread (6× CPU)", async ({ page }) => {
  test.setTimeout(150_000);
  await installFakeCoinbase(page, { deepBooks: ["BTC-USD"] });

  const mainThread = await worstFramesSwitchingToDeepBook(page, "/?bookWorker=0");
  expect(await page.evaluate(() => window.__tickstreamBook?.mode)).toBe("main");
  const worker = await worstFramesSwitchingToDeepBook(page, "/");
  expect(await page.evaluate(() => window.__tickstreamBook?.mode)).toBe("worker");

  const summary = {
    mainThreadWorstFrameMs: mainThread,
    workerWorstFrameMs: worker,
    ratio: Math.round((median(worker) / median(mainThread)) * 100) / 100,
  };
  test.info().annotations.push({ type: "perf", description: JSON.stringify(summary) });
  console.log(`deep book switch @ ${CPU_SLOWDOWN}× CPU`, summary);

  // A ratio, not a time: GitHub's runners are ~3× slower than the M2 this was tuned on (main thread
  // 250–350 ms vs 67–100 ms per switch), but the Worker saves about 40% on both. An absolute
  // "< 100 ms" limit, set from M2 numbers, failed there while the Worker was clearly better.
  const ratio = median(worker) / median(mainThread);
  expect.soft(ratio, "median worst frame, Worker ÷ main thread").toBeLessThan(MAX_WORKER_RATIO);
});
