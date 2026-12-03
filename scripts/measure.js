/*
 * Tickstream measurement script. Paste into the browser DevTools Console.
 *
 * Usage:
 *   1. Run a production build: npm run build && npx next start -p 3001
 *   2. Open http://localhost:3001, keep the tab in the FOREGROUND (hidden tabs throttle rAF).
 *   3. (Optional) DevTools → Performance → CPU: "6x slowdown".
 *   4. Paste this file into the Console and press Enter.
 *
 * For each simulator rate: 3s warm-up + 5 one-second snapshots, averaged.
 * At the end it prints a table and copies the results to the clipboard as JSON.
 */
(async () => {
  const RATES = [100, 500, 1000];
  const WARMUP_MS = 3000;
  /**
   * Extra settle time before the FIRST rate. Under 6x CPU slowdown, page load, hydration and
   * JIT compilation didn't fit into 3s and skewed the first rate (always 100 msg/s) the most.
   */
  const INITIAL_SETTLE_MS = 5000;
  const SAMPLES = 5;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const r1 = (v) => Math.round(v * 10) / 10;
  const history = window.__tickstreamPerf?.history;
  if (!history) throw new Error("window.__tickstreamPerf not found — is this the Tickstream page?");

  const radio = [...document.querySelectorAll("button[role=radio]")].find(
    (b) => b.textContent === "Simulator",
  );
  radio.click();
  await sleep(INITIAL_SETTLE_MS);

  const input = document.querySelector("input[type=range]");
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;

  const results = [];
  for (const rate of RATES) {
    console.log(`Measuring ${rate} msg/s …`);
    setValue.call(input, String(rate));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(WARMUP_MS);

    // history is a ring buffer capped at 120 entries: once full, its length stops growing.
    // So we count new snapshots relative to the last entry we saw, not by length.
    const marker = history.at(-1);
    const newCount = () => history.length - 1 - history.indexOf(marker);
    while (newCount() < SAMPLES) await sleep(100);
    const firstNew = history.indexOf(marker) + 1;
    const s = history.slice(firstNew, firstNew + SAMPLES);
    const avg = (k) => s.reduce((a, x) => a + (x[k] ?? 0), 0) / s.length;

    results.push({
      rate,
      msgPerSec: r1(avg("msgPerSec")),
      latencyAvgMs: r1(avg("latencyAvgMs")),
      latencyP95Ms: r1(avg("latencyP95Ms")),
      latencyMaxMs: r1(Math.max(...s.map((x) => x.latencyMaxMs ?? 0))),
      fps: r1(avg("fps")),
      fpsMin: r1(Math.min(...s.map((x) => x.fps))),
      busyMsPerSec: Math.round(avg("busyMsPerSec")),
      rowRendersPerSec: Math.round(avg("rowRendersPerSec")),
      rendersPerMessage: r1(avg("rendersPerMessage")),
    });
  }

  window.__tickstreamLastRun = results;
  console.table(results);
  const json = JSON.stringify({ userAgent: navigator.userAgent, results }, null, 2);
  try {
    copy(json); // DevTools Console utility
    console.log("✅ Results copied to the clipboard.");
  } catch {
    console.log(json);
  }
})();
