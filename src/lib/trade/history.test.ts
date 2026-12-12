import { describe, expect, it } from "vitest";
import { csvCell, csvFileName, type HistoryOrder, ordersToCsv, pairsIn } from "./history";

const at = Date.UTC(2026, 11, 9, 8, 30, 0);
const buy: HistoryOrder = {
  id: 1,
  productId: "BTC-USD",
  side: "buy",
  base: 0.1 + 0.2 - 0.28, // 0.020000000000000018: float noise must not reach the file
  quote: 1000,
  avgPrice: 50_000,
  at,
  realized: 0,
};
const sell: HistoryOrder = { ...buy, id: 2, side: "sell", base: 0.02, quote: 1100, avgPrice: 55_000, realized: 100 };

describe("trade history CSV", () => {
  it("writes a header and one plain-number row per order, CRLF line ends", () => {
    expect(ordersToCsv([sell, { ...buy, type: "limit" }])).toBe(
      "time_utc,pair,side,amount,coin,avg_price_usd,total_usd,realized_pnl_usd,order_type\r\n" +
        "2026-12-09T08:30:00.000Z,BTC-USD,sell,0.02,BTC,55000,1100,100,market\r\n" +
        "2026-12-09T08:30:00.000Z,BTC-USD,buy,0.02,BTC,50000,1000,,limit\r\n",
    );
  });

  it("an empty history is just the header", () => {
    expect(ordersToCsv([])).toBe("time_utc,pair,side,amount,coin,avg_price_usd,total_usd,realized_pnl_usd,order_type\r\n");
  });

  it("keeps small prices and losses exact, and rounds USD to cents", () => {
    const shib: HistoryOrder = {
      ...sell,
      productId: "SHIB-USD",
      base: 1_000_000,
      avgPrice: 0.00001234,
      quote: 12.345,
      realized: -3.456,
    };
    expect(ordersToCsv([shib]).split("\r\n")[1]).toBe(
      "2026-12-09T08:30:00.000Z,SHIB-USD,sell,1000000,SHIB,0.00001234,12.35,-3.46,market",
    );
  });

  it("marks a sell with unknown cost as unknown instead of 0", () => {
    const oldSave = { ...sell, realized: undefined };
    const unknownCost = { ...sell, realized: null };
    for (const o of [oldSave, unknownCost]) {
      expect(ordersToCsv([o]).split("\r\n")[1]?.endsWith(",unknown,market")).toBe(true);
    }
  });

  it("quotes cells with commas or quotes and defuses formulas", () => {
    expect(csvCell("BTC-USD")).toBe("BTC-USD");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("@SUM(1,2)")).toBe(`"'@SUM(1,2)"`);
  });

  it("names the file after the local date and the filtered pair", () => {
    const day = new Date(2026, 11, 9, 23, 59);
    expect(csvFileName(day)).toBe("tickstream-trades-2026-12-09.csv");
    expect(csvFileName(day, "ETH-USD")).toBe("tickstream-trades-ETH-USD-2026-12-09.csv");
    expect(csvFileName(day, "../x")).toBe("tickstream-trades-x-2026-12-09.csv");
  });

  it("lists each traded pair once, alphabetically", () => {
    expect(pairsIn([sell, { ...buy, productId: "ETH-USD" }, buy])).toEqual(["BTC-USD", "ETH-USD"]);
  });
});
