"use client";

import { useEffect, useRef } from "react";
import { CoinbaseFeed } from "@/lib/feed/coinbase";
import { PRODUCT_IDS } from "@/lib/feed/products";
import { SimulatorFeed } from "@/lib/feed/simulator";
import type { TickSource, TickSourceHandlers } from "@/lib/feed/source";
import { TickBuffer } from "@/lib/feed/tick-buffer";
import { measureBusy, perf, runInFrame } from "@/lib/perf/runtime";
import { useTickerStore } from "@/store/ticker-store";

/**
 * Starts the selected data source (Coinbase or simulator) and stops it on unmount
 * or when the source changes.
 * In dev, React StrictMode runs the effect twice (start → stop → start);
 * thanks to the cleanup function, the first source is closed cleanly.
 */
export function useTickSource(): void {
  const source = useTickerStore((s) => s.source);
  const simRef = useRef<SimulatorFeed | null>(null);

  useEffect(() => {
    // Store actions are taken once via getState(): no need to subscribe
    // and re-render to call a function.
    const { applyTicks, setStatus, setError, simRate } = useTickerStore.getState();

    // Messages go into the buffer; the store is updated at most once per frame (rAF).
    // The render now happens inside the rAF callback, so the main-thread cost is measured there.
    const buffer = new TickBuffer((ticks) => runInFrame(() => applyTicks(ticks)));

    const handlers: TickSourceHandlers = {
      onTick: (tick) => {
        perf.recordMessage();
        // The push cost is measured too: same measurement scope as the naive version.
        measureBusy(() => buffer.push(tick));
      },
      onStatus: setStatus,
      onError: setError,
    };

    let feed: TickSource;
    if (source === "simulator") {
      const sim = new SimulatorFeed(PRODUCT_IDS, handlers, { rate: simRate });
      simRef.current = sim;
      feed = sim;
    } else {
      feed = new CoinbaseFeed(PRODUCT_IDS, handlers);
    }

    feed.start();
    return () => {
      feed.stop();
      buffer.dispose(); // undrawn data from the old source must not leak into the new one
      simRef.current = null;
    };
  }, [source]);

  // Forward slider changes straight to the running simulator.
  // Uses subscribe instead of a React render: no restart, no extra render.
  useEffect(
    () =>
      useTickerStore.subscribe((state, prev) => {
        if (state.simRate !== prev.simRate) simRef.current?.setRate(state.simRate);
      }),
    [],
  );
}
