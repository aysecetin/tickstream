import { expect, type Page, test } from "@playwright/test";
import { type FakeCoinbase, installFakeCoinbase } from "./fake-coinbase";

let fake: FakeCoinbase;

test.beforeEach(async ({ page }) => {
  fake = await installFakeCoinbase(page);
  await page.goto("/");
});

const watchlist = (page: Page) => page.locator("#markets table");
const pairRow = (page: Page, base: string) =>
  watchlist(page).locator("tr").filter({ has: page.locator(`button[data-product-id="${base}-USD"]`) });
const connectionBadge = (page: Page) => page.locator("[data-status][data-source]");
const orderBookStatus = (page: Page) =>
  page.getByRole("region", { name: /Order book/ }).getByRole("status");
const tradePanel = (page: Page) => page.getByRole("region", { name: "Simulated trading" });
const portfolio = (page: Page) => page.getByRole("region", { name: "Simulated portfolio" });
const summary = (page: Page) => page.getByRole("region", { name: "Portfolio summary" });
const tradeHistory = (page: Page) => page.getByRole("region", { name: "Trade history" });

test("streams live prices into the watchlist", async ({ page }) => {
  await expect(connectionBadge(page)).toHaveText(/Live/);
  await expect(pairRow(page, "BTC")).toContainText(/49,\d{3}\.\d{2}|50,\d{3}\.\d{2}/);
  await expect(pairRow(page, "ETH")).toContainText(/2,\d{3}\.\d{2}/);
  // Every one of the 20 pairs gets a price (no row left "waiting…").
  await expect(watchlist(page).getByText("waiting…")).toHaveCount(0);
});

test("selecting a pair moves the detail panel and the order book", async ({ page }) => {
  await expect(orderBookStatus(page)).toHaveText("Live");
  await expect(page.getByRole("heading", { name: /Order book BTC\/USD/ })).toBeVisible();

  await pairRow(page, "ETH").click();
  await expect(page.getByRole("heading", { name: /Order book ETH\/USD/ })).toBeVisible();
  await expect(page.locator("#detail-title")).toHaveText("ETH/USD");
  await expect(orderBookStatus(page)).toHaveText("Live");

  // Keyboard: ↓ from ETH selects the next pair (SOL).
  await page.locator('button[data-product-id="ETH-USD"]').press("ArrowDown");
  await expect(page.locator("#detail-title")).toHaveText("SOL/USD");
  await expect(page.locator('button[data-product-id="SOL-USD"]')).toBeFocused();
});

test("a simulated buy fills against the book and shows up in the portfolio", async ({ page }) => {
  await expect(portfolio(page)).toContainText("No holdings yet");
  const ticket = tradePanel(page);
  await expect(orderBookStatus(page)).toHaveText("Live");

  await ticket.getByLabel("Spend (USD)").fill("1000");
  // Asks start 0.05% above $50,000 at 1 BTC each: $1,000 fits in the first level.
  await expect(ticket.getByText("Avg. price")).toBeVisible();
  await expect(ticket).toContainText("1 level");

  await ticket.getByRole("button", { name: "Review buy" }).click();
  await ticket.getByRole("button", { name: "Confirm buy" }).click();
  await expect(ticket.getByRole("status")).toContainText("Simulated buy filled");
  await expect(ticket).toContainText("Recent simulated orders");

  const holdings = portfolio(page);
  await expect(holdings.getByRole("listitem").filter({ hasText: "BTC" })).toBeVisible();
  await expect(summary(page)).toContainText("$9,000.00"); // cash left

  // The play-money account survives a reload.
  await page.reload();
  await expect(portfolio(page).getByRole("listitem").filter({ hasText: "BTC" })).toBeVisible();
  await expect(summary(page)).toContainText("$9,000.00");
});

test("trade history lists buys and sells with realized P&L and exports them as CSV", async ({ page }) => {
  const history = tradeHistory(page);
  await expect(history).toContainText("No orders yet");
  const ticket = tradePanel(page);
  await expect(orderBookStatus(page)).toHaveText("Live");

  await ticket.getByLabel("Spend (USD)").fill("1000");
  await ticket.getByRole("button", { name: "Review buy" }).click();
  await ticket.getByRole("button", { name: "Confirm buy" }).click();
  await expect(ticket.getByRole("status")).toContainText("Simulated buy filled");

  await ticket.getByRole("group", { name: "Order side" }).getByRole("button", { name: "Sell" }).click();
  await ticket.getByLabel("Sell (BTC)").fill("0.01");
  await ticket.getByRole("button", { name: "Review sell" }).click();
  await ticket.getByRole("button", { name: "Confirm sell" }).click();
  await expect(ticket.getByRole("status")).toContainText("Simulated sell filled");

  // Newest first. Bought at the ask and sold at the bid 0.1% lower: a small loss is locked in.
  const rows = history.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Sell");
  await expect(rows.nth(0)).toContainText("-$0.50");
  await expect(rows.nth(1)).toContainText("Buy");
  await expect(history).toContainText("2 orders · realized -$0.50");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    history.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^tickstream-trades-\d{4}-\d{2}-\d{2}\.csv$/);
  const lines = (await streamText(await download.createReadStream())).trimEnd().split("\r\n");
  expect(lines[0]).toBe("time_utc,pair,side,amount,coin,avg_price_usd,total_usd,realized_pnl_usd,order_type");
  expect(lines).toHaveLength(3);
  expect(lines[1]).toMatch(/^\S+Z,BTC-USD,sell,0\.01,BTC,49975,499\.75,-0\.5,market$/);
  expect(lines[2]).toMatch(/^\S+Z,BTC-USD,buy,[\d.]+,BTC,50025,1000,,market$/);

  // The history is part of the saved account.
  await page.reload();
  await expect(tradeHistory(page).locator("tbody tr")).toHaveCount(2);
});

async function streamText(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

test("the chart range buttons refetch candles of the right size and relabel the chart", async ({ page }) => {
  // The detail panel is named after the selected pair, so find it by its heading id.
  const chart = page.locator('section[aria-labelledby="detail-title"]');
  const ranges = chart.getByRole("group", { name: "Chart range" });
  await expect(chart.getByRole("img", { name: "BTC price over the last 24 hours" })).toBeVisible();
  await expect(ranges.getByRole("button", { name: "24H" })).toHaveAttribute("aria-pressed", "true");
  await expect(chart).toContainText("5-minute closes");

  await ranges.getByRole("button", { name: "1W" }).click();
  await expect(chart.getByRole("img", { name: "BTC price over the last 7 days" })).toBeVisible();
  await expect(ranges.getByRole("button", { name: "1W" })).toHaveAttribute("aria-pressed", "true");
  await expect(ranges.getByRole("button", { name: "24H" })).toHaveAttribute("aria-pressed", "false");
  await expect(chart).toContainText("hourly closes");

  await ranges.getByRole("button", { name: "1H" }).click();
  await expect(chart.getByRole("img", { name: "BTC price over the last hour" })).toBeVisible();
  await expect(chart).toContainText("1-minute closes");

  // Each range asked Coinbase for its own candle size and window (1 h = 60 one-minute candles).
  const asked = fake.candleRequests().filter((r) => r.productId === "BTC-USD");
  expect(asked.map((r) => [r.granularity, r.count])).toEqual([
    [300, 288],
    [3600, 168],
    [60, 60],
  ]);

  // The chosen range stays when another pair is selected.
  await pairRow(page, "ETH").locator("button[data-product-id]").click();
  await expect(chart.getByRole("img", { name: "ETH price over the last hour" })).toBeVisible();
});

test("favorites stay on top, column headers sort, and both survive a reload", async ({ page }) => {
  const names = () => watchlist(page).locator("button[data-product-id]").evaluateAll((els) =>
    els.map((el) => (el as HTMLElement).dataset.productId!.split("-")[0]),
  );
  await expect(pairRow(page, "BTC")).toContainText("$");
  expect((await names()).slice(0, 3)).toEqual(["BTC", "ETH", "SOL"]);

  // Starring moves a pair to the top without selecting it.
  await watchlist(page).getByRole("button", { name: "Favorite SOL" }).click();
  await expect.poll(async () => (await names())[0]).toBe("SOL");
  await expect(watchlist(page).getByRole("button", { name: "Favorite SOL" })).toHaveAttribute("aria-pressed", "true");
  await expect(pairRow(page, "BTC").locator("button[data-product-id]")).toHaveAttribute("aria-current", "true");

  // Price: biggest first, then smallest first; the favorite stays on top either way.
  const price = watchlist(page).getByRole("columnheader", { name: "Price" });
  await price.getByRole("button").click();
  await expect(price).toHaveAttribute("aria-sort", "descending");
  await expect.poll(async () => (await names()).slice(0, 3)).toEqual(["SOL", "BTC", "ETH"]);
  await price.getByRole("button").click();
  await expect(price).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(async () => (await names()).slice(-2)).toEqual(["ETH", "BTC"]);

  // ↓ follows the order on screen: from the favorite to the row under it.
  await watchlist(page).getByRole("columnheader", { name: "Pair" }).getByRole("button").click();
  await expect.poll(async () => (await names()).slice(0, 3)).toEqual(["SOL", "AAVE", "ADA"]);
  await pairRow(page, "SOL").locator("button[data-product-id]").focus();
  await page.keyboard.press("ArrowDown");
  await expect(pairRow(page, "AAVE").locator("button[data-product-id]")).toBeFocused();

  await page.reload();
  await expect.poll(async () => (await names()).slice(0, 3)).toEqual(["SOL", "AAVE", "ADA"]);
});

test("a limit order reserves funds, survives a reload and fills when the live price reaches it", async ({ page }) => {
  const ticket = tradePanel(page);
  const open = ticket.getByRole("list", { name: "Open limit orders" });
  await expect(orderBookStatus(page)).toHaveText("Live");
  await ticket.getByRole("group", { name: "Order type" }).getByRole("button", { name: "Limit" }).click();

  // BTC trades around $50,000: a buy limit above that would fill now, so it's refused.
  await ticket.getByLabel("Limit price (USD)").fill("51000");
  await ticket.getByLabel("Spend (USD)").fill("1000");
  await expect(ticket.getByRole("alert")).toContainText("below the current price");

  await ticket.getByLabel("Limit price (USD)").fill("49000");
  await ticket.getByRole("button", { name: "Review limit buy" }).click();
  await ticket.getByRole("button", { name: "Place limit buy" }).click();
  await expect(open.getByRole("listitem")).toHaveCount(1);
  await expect(ticket).toContainText("$9,000.00"); // the rest is reserved
  await expect(summary(page)).toContainText("$10,000.00"); // nothing has moved yet

  await page.reload();
  await expect(open.getByRole("listitem")).toContainText("@ 49,000.00");
  await expect(tradeHistory(page)).toContainText("No orders yet");

  fake.setPrice("BTC-USD", 48_900);
  await expect(page.getByText("Limit buy filled: BTC/USD at 49,000.00")).toBeVisible();
  await expect(open).toHaveCount(0);
  await expect(tradeHistory(page).locator("tbody tr")).toContainText("Buy · limit");
  await expect(portfolio(page).getByRole("listitem").filter({ hasText: "BTC" })).toBeVisible();
  await expect(summary(page)).toContainText("$9,000.00");

  // A sell limit can be cancelled, which frees the coins again.
  await ticket.getByRole("group", { name: "Order type" }).getByRole("button", { name: "Limit" }).click();
  await ticket.getByRole("group", { name: "Order side" }).getByRole("button", { name: "Sell" }).click();
  await ticket.getByLabel("Limit price (USD)").fill("60000");
  await ticket.getByRole("button", { name: "Max" }).click();
  await ticket.getByRole("button", { name: "Review limit sell" }).click();
  await ticket.getByRole("button", { name: "Place limit sell" }).click();
  await expect(ticket).toContainText("Available: 0 BTC");
  await open.getByRole("button", { name: /Cancel sell/ }).click();
  await expect(open).toHaveCount(0);
  await expect(ticket).not.toContainText("Available: 0 BTC");
});

test("validation refuses an order larger than the balance", async ({ page }) => {
  const ticket = tradePanel(page);
  await expect(orderBookStatus(page)).toHaveText("Live");
  await ticket.getByLabel("Spend (USD)").fill("20000");
  await expect(ticket.getByRole("alert")).toBeVisible();
  await expect(ticket.getByRole("button", { name: "Review buy" })).toBeDisabled();
});

test("the simulator is labeled and turns off real-data-only panels", async ({ page }) => {
  await page.getByRole("radio", { name: "Simulator" }).click();
  await expect(connectionBadge(page)).toHaveText(/Simulating/);
  await expect(page.getByText("Simulated data: prices are generated in your browser")).toBeVisible();
  await expect(orderBookStatus(page)).toHaveText("Live data only");
  await expect(tradePanel(page)).toContainText("off while prices are simulated");

  await page.getByRole("radio", { name: "Coinbase (live)" }).click();
  await expect(connectionBadge(page)).toHaveText(/Live/);
  await expect(page.getByText("Simulated data: prices are generated in your browser")).toBeHidden();
});

test("a lost connection dims prices, pauses trading and recovers", async ({ page }) => {
  await expect(orderBookStatus(page)).toHaveText("Live");
  await expect(pairRow(page, "BTC")).not.toContainText("waiting…");

  fake.setAccepting(false);
  fake.dropAll();

  await expect(connectionBadge(page)).toHaveText(/Reconnecting/);
  await expect(watchlist(page)).toHaveAttribute("data-stale", "true");
  // The notice waits out a 2 s grace period, then says how old the prices are.
  await expect(page.getByText(/Prices paused: last live update \d+s ago/)).toBeVisible({ timeout: 10_000 });
  await expect(tradePanel(page).getByLabel("Spend (USD)")).toBeDisabled();
  await expect(portfolio(page)).toHaveAttribute("data-stale", "true");

  fake.setAccepting(true);
  // Backoff grows with each failed attempt; a few seconds of outage keeps the next retry short.
  await expect(connectionBadge(page)).toHaveText(/Live/, { timeout: 20_000 });
  await expect(page.getByText(/Prices paused/)).toBeHidden();
  await expect(watchlist(page)).not.toHaveAttribute("data-stale");
  await expect(orderBookStatus(page)).toHaveText("Live", { timeout: 20_000 });
  await expect(tradePanel(page).getByLabel("Spend (USD)")).toBeEnabled();
});

test("the Drop connection button reconnects on its own", async ({ page }) => {
  await expect(connectionBadge(page)).toHaveText(/Live/);
  await page.getByRole("button", { name: "Drop connection" }).click();
  await expect(connectionBadge(page)).toHaveText(/Live/, { timeout: 10_000 });
  await expect(page.getByText(/Prices paused/)).toBeHidden();
});

test("the order book is built in a Worker, with a main-thread fallback (?bookWorker=0)", async ({ page }) => {
  await expect(orderBookStatus(page)).toHaveText("Live");
  expect(await page.evaluate(() => window.__tickstreamBook?.mode)).toBe("worker");
  await expect(page.getByRole("region", { name: /Order book/ })).toContainText("40 price levels held");

  await page.goto("/?bookWorker=0");
  await expect(orderBookStatus(page)).toHaveText("Live");
  expect(await page.evaluate(() => window.__tickstreamBook?.mode)).toBe("main");
  await expect(page.getByRole("region", { name: /Order book/ })).toContainText("40 price levels held");
});

test("the portfolio summary and trade buttons fit on the first screen; performance opens on click", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(orderBookStatus(page)).toHaveText("Live");
  const sides = tradePanel(page).getByRole("group", { name: "Order side" });
  await expect(summary(page)).toBeInViewport({ ratio: 1 });
  await expect(sides.getByRole("button", { name: "Buy" })).toBeInViewport({ ratio: 1 });
  await expect(sides.getByRole("button", { name: "Sell" })).toBeInViewport({ ratio: 1 });

  const perf = page.getByRole("region", { name: "Performance" });
  await expect(perf).toContainText(/\d+ msg\/s.*ms latency.*\d+ FPS/);
  await expect(perf.getByText("Renders / message")).toBeHidden();
  await perf.locator("summary").click();
  await expect(perf.getByText("Renders / message")).toBeVisible();

  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await perf.locator("summary").click();
  expect((await perf.locator("summary").boundingBox())!.height).toBeLessThan(40); // one line
});

test("the how-to box shows on the first visit and stays closed", async ({ page }) => {
  const box = page.getByRole("region", { name: "How to try it" });
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "Close how to try it" }).click();
  await expect(box).toBeHidden();
  await page.reload();
  await expect(connectionBadge(page)).toHaveText(/Live/);
  await expect(box).toBeHidden();
});

test("on a phone a Buy / Sell bar jumps to the trade panel", async ({ page }) => {
  const bar = page.getByRole("link", { name: "Buy / Sell" });
  await expect(bar).toBeHidden(); // two-column desktop layout

  await page.setViewportSize({ width: 375, height: 800 });
  await expect(orderBookStatus(page)).toHaveText("Live");
  await expect(bar).toBeInViewport({ ratio: 1 });
  await bar.click();
  await expect(tradePanel(page).getByRole("group", { name: "Order side" })).toBeInViewport({ ratio: 1 });
  await expect(bar).toBeHidden(); // it would cover the panel's own buttons

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(bar).toBeVisible();
});

test("the interface switches to Turkish and remembers it", async ({ page }) => {
  await expect(orderBookStatus(page)).toHaveText("Live");
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "TR" }).click();

  const trade = page.getByRole("region", { name: "Simülasyon alım-satım" });
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await expect(connectionBadge(page)).toHaveText("Canlı");
  await expect(page.getByRole("region", { name: "Portföy özeti" })).toContainText("Toplam değer");

  // Messages from the order rules are translated too.
  await trade.getByLabel("Harca (USD)").fill("20000");
  await expect(trade.getByRole("alert")).toHaveText("Sanal bakiyenizde yeterli USD yok.");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await expect(trade.getByRole("group", { name: "Emir yönü" }).getByRole("button", { name: "Al", exact: true })).toBeVisible();

  // Turkish words are longer: the narrow layout still mustn't scroll sideways.
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect((await page.getByRole("region", { name: "Performans" }).locator("summary").boundingBox())!.height).toBeLessThan(40);
});
