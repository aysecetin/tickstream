"use client";

import { SIM_MAX_RATE, SIM_MIN_RATE } from "@/lib/feed/simulator";
import { type SourceKind, useTickerStore } from "@/store/ticker-store";
import styles from "./Dashboard.module.css";

const SOURCES: ReadonlyArray<{ kind: SourceKind; label: string }> = [
  { kind: "coinbase", label: "Coinbase (live)" },
  { kind: "simulator", label: "Simulator" },
];

export function SourceControls() {
  const source = useTickerStore((s) => s.source);
  const simRate = useTickerStore((s) => s.simRate);
  // Actions never change, so selecting them doesn't cause extra renders.
  const setSource = useTickerStore((s) => s.setSource);
  const setSimRate = useTickerStore((s) => s.setSimRate);
  const requestDrop = useTickerStore((s) => s.requestDrop);
  const canDrop = useTickerStore((s) => s.source === "coinbase" && s.status === "open");
  const simActive = source === "simulator";

  return (
    <div className={styles.controls}>
      <div className={styles.segmented} role="radiogroup" aria-label="Data source">
        {SOURCES.map(({ kind, label }) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={source === kind}
            className={styles.segment}
            onClick={() => setSource(kind)}
          >
            {label}
          </button>
        ))}
      </div>

      <label className={styles.rate} data-disabled={!simActive}>
        <span>Rate</span>
        <input
          type="range"
          min={SIM_MIN_RATE}
          max={SIM_MAX_RATE}
          step={10}
          value={simRate}
          disabled={!simActive}
          onChange={(e) => setSimRate(Number(e.target.value))}
        />
        <output className={styles.rateValue}>{simRate} msg/s</output>
      </label>

      {/* Test button: simulates an abrupt network loss to demo reconnection. */}
      <button
        type="button"
        className={styles.dropButton}
        onClick={requestDrop}
        disabled={!canDrop}
        title="Simulate a network drop to watch the automatic reconnect"
      >
        Drop connection
      </button>
    </div>
  );
}
