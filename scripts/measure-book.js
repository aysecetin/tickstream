/*
 * Order book measurement. Paste into the DevTools Console on a production build.
 * Run it twice, alternating: once on /?book=0 (book off) and once on / (book on).
 *
 * 1. Steady state: Coinbase source, BTC-USD selected, 4 s warm-up, 10 one-second snapshots.
 * 2. Book on only: 6 switches BTC ↔ ETH; for each, the worst frame within 1.5 s of the click
 *    and the snapshot's parse + build time.
 * Prints a summary and copies it to the clipboard as JSON.
 */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const r1 = (v) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);
  const history = window.__tickstreamPerf?.history;
  if (!history) throw new Error("Not the Tickstream page?");
  const bookOn = new URLSearchParams(location.search).get("book") !== "0";

  const radio = [...document.querySelectorAll("button[role=radio]")].find((b) => b.textContent === "Coinbase (live)");
  if (radio?.getAttribute("aria-checked") !== "true") radio?.click();
  const select = (id) => document.querySelector(`button[data-product-id="${id}"]`)?.closest("tr")?.click();
  select("BTC-USD");
  await sleep(4000);

  // ── 1. Steady state ──
  console.log(`Steady state, book ${bookOn ? "ON" : "OFF"} …`);
  const marker = history.at(-1);
  while (history.length - 1 - history.indexOf(marker) < 10) await sleep(100);
  const s = history.slice(history.indexOf(marker) + 1, history.indexOf(marker) + 11);
  const avg = (k) => s.reduce((a, x) => a + (x[k] ?? 0), 0) / s.length;
  const steady = {
    msgPerSec: r1(avg("msgPerSec")),
    fps: r1(avg("fps")),
    fpsMin: r1(Math.min(...s.map((x) => x.fps))),
    worstFrameMs: r1(Math.max(...s.map((x) => x.worstFrameMs ?? 0))),
    busyMsPerSec: Math.round(avg("busyMsPerSec")),
    rowRendersPerSec: Math.round(avg("rowRendersPerSec")),
    bookRendersPerSec: r1(avg("bookRendersPerSec")),
  };

  // ── 2. Product switches (book on only) ──
  const switches = [];
  if (bookOn) {
    for (let i = 0; i < 6; i++) {
      const target = i % 2 === 0 ? "ETH-USD" : "BTC-USD";
      console.log(`Switch ${i + 1}/6 → ${target} …`);
      let worst = 0;
      let last = performance.now();
      let running = true;
      const loop = (t) => {
        worst = Math.max(worst, t - last);
        last = t;
        if (running) requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      select(target);
      await sleep(1500);
      running = false;
      const t0 = performance.now();
      while (window.__tickstreamBook?.status !== "ready" && performance.now() - t0 < 10000) await sleep(50);
      const stats = window.__tickstreamBook?.stats;
      switches.push({
        to: target,
        worstFrameMs: r1(worst),
        snapshotKB: stats ? Math.round(stats.lastSnapshotChars / 1024) : null,
        snapshotParseBuildMs: r1(stats?.lastSnapshotMs),
      });
      await sleep(1500);
    }
  }

  const result = { bookOn, userAgent: navigator.userAgent, steady, switches };
  window.__tickstreamBookRun = result;
  console.table([steady]);
  if (switches.length) console.table(switches);
  try {
    copy(JSON.stringify(result, null, 2));
    console.log("✅ Results copied to the clipboard.");
  } catch {
    console.log(JSON.stringify(result, null, 2));
  }
})();
