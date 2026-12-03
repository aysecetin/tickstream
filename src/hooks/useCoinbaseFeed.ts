"use client";

import { useEffect } from "react";
import { CoinbaseFeed } from "@/lib/feed/coinbase";
import { PRODUCT_IDS } from "@/lib/feed/products";
import { useTickerStore } from "@/store/ticker-store";

/**
 * Starts the feed when the component mounts and closes it on unmount.
 * In dev, React StrictMode runs the effect twice (start → stop → start);
 * thanks to the cleanup function, the first socket is closed cleanly.
 */
export function useCoinbaseFeed(): void {
  useEffect(() => {
    // Store actions are taken once via getState(): no need to subscribe
    // and re-render to call a function.
    const { pushTick, setStatus, setError } = useTickerStore.getState();
    const feed = new CoinbaseFeed(PRODUCT_IDS, {
      onTick: pushTick,
      onStatus: setStatus,
      onError: setError,
    });
    feed.start();
    return () => feed.stop();
  }, []);
}
