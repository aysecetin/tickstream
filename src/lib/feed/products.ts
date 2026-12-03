/** The 20 USD pairs we track. Order = initial table order. */
export const PRODUCT_IDS = [
  "BTC-USD",
  "ETH-USD",
  "SOL-USD",
  "XRP-USD",
  "DOGE-USD",
  "ADA-USD",
  "AVAX-USD",
  "LINK-USD",
  "DOT-USD",
  "LTC-USD",
  "BCH-USD",
  "UNI-USD",
  "ATOM-USD",
  "XLM-USD",
  "NEAR-USD",
  "AAVE-USD",
  "ETC-USD",
  "FIL-USD",
  "ALGO-USD",
  "SHIB-USD",
] as const;

export type ProductId = (typeof PRODUCT_IDS)[number];
