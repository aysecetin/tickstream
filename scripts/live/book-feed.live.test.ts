/**
 * LIVE check (needs network, not part of `npm test`): run with `npm run test:live`.
 *
 * Drives BookFeed against the real Coinbase feed through a user's journey:
 * BTC-USD book → switch to ETH-USD → network drop → recovery. Records how long each
 * step takes to reach a ready book and the snapshot sizes involved.
 */
import { expect, it } from "vitest";
import { BookFeed, type BookFeedStatus } from "../../src/lib/book/book-feed";

it("BookFeed: BTC → switch to ETH → drop → recovers", async () => {
  const statuses: BookFeedStatus[] = [];
  const errors: string[] = [];
  const feed = new BookFeed("BTC-USD", {
    onChange: () => {
      if (statuses.at(-1) !== feed.status) statuses.push(feed.status);
    },
    onError: (m) => errors.push(m),
  });

  const waitReady = async (productId: string) => {
    const t0 = performance.now();
    while (!(feed.status === "ready" && feed.book.productId === productId)) {
      if (performance.now() - t0 > 20_000) throw new Error(`timeout waiting for ${productId}`);
      await new Promise((r) => setTimeout(r, 10));
    }
    return Math.round(performance.now() - t0);
  };
  const snap = () => ({
    levels: feed.book.view(0).depth,
    kb: Math.round(feed.stats.lastSnapshotChars / 1024),
    parseAndBuildMs: +feed.stats.lastSnapshotMs.toFixed(1),
  });

  feed.start();
  const btcMs = await waitReady("BTC-USD");
  const btc = snap();
  await new Promise((r) => setTimeout(r, 3_000));
  const btcView = feed.book.view(3);

  feed.setProduct("ETH-USD");
  const ethMs = await waitReady("ETH-USD");
  const eth = snap();
  await new Promise((r) => setTimeout(r, 2_000));
  const ethView = feed.book.view(3);

  feed.simulateDrop();
  const dropMs = await waitReady("ETH-USD");
  await new Promise((r) => setTimeout(r, 1_000));
  feed.stop();

  const report = {
    timeToReadyMs: { btcFirstConnect: btcMs, switchToEth: ethMs, recoverAfterDrop: dropMs },
    snapshots: { btc, eth },
    statusTransitions: statuses.join(" → "),
    btcTop: btcView.bids.map((l) => l.priceText).join(", ") + " | " + btcView.asks.map((l) => l.priceText).join(", "),
    ethTop: ethView.bids.map((l) => l.priceText).join(", ") + " | " + ethView.asks.map((l) => l.priceText).join(", "),
    spreads: { btc: btcView.spread, eth: ethView.spread },
    stats: feed.stats,
    errors,
  };
  console.log(JSON.stringify(report, null, 1));

  expect(errors).toEqual([]);
  expect(feed.stats.resyncs).toBe(0);
  expect(btcView.spread).toBeGreaterThan(0);
  expect(ethView.spread).toBeGreaterThan(0);
  // ETH trades far below BTC: if a stale BTC message leaked into the ETH book, the best bid would be wrong by orders of magnitude.
  expect(Number(ethView.bids[0]?.priceText)).toBeLessThan(Number(btcView.bids[0]?.priceText) / 5);
}, 90_000);
