import { expect, test } from "@playwright/test";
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
