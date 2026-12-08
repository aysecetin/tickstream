import { expect, type Page, test } from "@playwright/test";
import { type FakeCoinbase, installFakeCoinbase } from "./fake-coinbase";

let fake: FakeCoinbase;

test.beforeEach(async ({ page }) => {
  fake = await installFakeCoinbase(page);
  await page.goto("/");
});

const watchlist = (page: Page) => page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Pair" }) });
const pairRow = (page: Page, base: string) =>
  watchlist(page).locator("tr").filter({ has: page.locator(`button[data-product-id="${base}-USD"]`) });
const connectionBadge = (page: Page) => page.locator("[data-status][data-source]");
const orderBookStatus = (page: Page) =>
  page.getByRole("region", { name: /Order book/ }).getByRole("status");
const tradePanel = (page: Page) => page.getByRole("region", { name: "Simulated trading" });
const portfolio = (page: Page) => page.getByRole("region", { name: "Simulated portfolio" });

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
  await expect(holdings).toContainText("$9,000.00"); // cash left

  // The play-money account survives a reload.
  await page.reload();
  await expect(portfolio(page).getByRole("listitem").filter({ hasText: "BTC" })).toBeVisible();
  await expect(portfolio(page)).toContainText("$9,000.00");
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
