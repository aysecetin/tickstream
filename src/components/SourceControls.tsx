"use client";

import { SIM_MAX_RATE, SIM_MIN_RATE } from "@/lib/feed/simulator";
import { type SourceKind, useTickerStore } from "@/store/ticker-store";
import { useT } from "@/store/locale-store";
import styles from "./Dashboard.module.css";

const SOURCES: readonly SourceKind[] = ["coinbase", "simulator"];

export function SourceControls() {
  const t = useT();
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
      <div className={styles.segmented} role="radiogroup" aria-label={t.source.group}>
        {SOURCES.map((kind) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={source === kind}
            className={styles.segment}
            onClick={() => setSource(kind)}
          >
            {t.source[kind]}
          </button>
        ))}
      </div>

      <label className={styles.rate} data-disabled={!simActive}>
        <span>{t.source.rate}</span>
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
        title={t.source.dropHint}
      >
        {t.source.drop}
      </button>
    </div>
  );
}
