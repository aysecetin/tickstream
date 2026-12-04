/**
 * Number formatting. Creating an Intl.NumberFormat is expensive, so
 * formatters are created once and cached; they're not rebuilt on every render.
 * Locale is fixed ("en-US") so server and client output match (no hydration mismatch).
 */
const priceFormatters = new Map<number, Intl.NumberFormat>();

function priceFormatter(decimals: number): Intl.NumberFormat {
  let f = priceFormatters.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    priceFormatters.set(decimals, f);
  }
  return f;
}

/** Decimal places by price size: BTC 2, XLM 4, SHIB 8. */
export function formatPrice(price: number): string {
  const decimals = price >= 1 ? 2 : price >= 0.01 ? 4 : 8;
  return priceFormatter(decimals).format(price);
}

const pctFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

export function formatPct(pct: number): string {
  return `${pctFormatter.format(pct)}%`;
}

const compactUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

/** 1234567 → "$1.2M" */
export function formatCompactUsd(value: number): string {
  return compactUsd.format(value);
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const signedUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", signDisplay: "exceptZero" });

export function formatUsd(value: number): string {
  return usd.format(value);
}

/** Profit/loss: "+$12.30", "-$4.00", "$0.00" */
export function formatSignedUsd(value: number): string {
  return signedUsd.format(value);
}
