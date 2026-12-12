"use client";

import { useEffect, useState } from "react";
import type { PerfSnapshot } from "@/lib/perf/monitor";
import { startFrameCounter, takeSnapshot } from "@/lib/perf/runtime";
import styles from "./PerfPanel.module.css";

const SNAPSHOT_INTERVAL_MS = 1000;

function fmt(value: number | null, digits = 0): string {
  return value === null ? "—" : value.toFixed(digits);
}

/**
 * Reads a snapshot once per second and renders itself only then.
 * Not subscribed to the store: price messages don't re-render this panel.
 */
export function PerfPanel() {
  const [snap, setSnap] = useState<PerfSnapshot | null>(null);

  useEffect(() => {
    const stopFrames = startFrameCounter();
    takeSnapshot(); // drop the noisy window from page load
    const id = setInterval(() => setSnap(takeSnapshot()), SNAPSHOT_INTERVAL_MS);
    return () => {
      clearInterval(id);
      stopFrames();
    };
  }, []);

  const stats: ReadonlyArray<{ label: string; value: string; hint: string }> = [
    { label: "Messages / s", value: fmt(snap?.msgPerSec ?? null), hint: "Incoming updates" },
    {
      label: "Latency avg",
      value: `${fmt(snap?.latencyAvgMs ?? null, 1)} ms`,
      hint: `p95 ${fmt(snap?.latencyP95Ms ?? null, 1)} ms · max ${fmt(snap?.latencyMaxMs ?? null, 0)} ms`,
    },
    {
      label: "FPS",
      value: fmt(snap?.fps ?? null),
      hint: `worst frame ${fmt(snap?.worstFrameMs ?? null, 0)} ms`,
    },
    {
      label: "Main thread (JS)",
      value: `${fmt(snap ? snap.busyMsPerSec / 10 : null, 1)} %`,
      hint: `${fmt(snap?.busyMsPerSec ?? null, 0)} ms/s in JS + React`,
    },
    {
      label: "Row renders / s",
      value: fmt(snap?.rowRendersPerSec ?? null),
      hint: "Committed row renders",
    },
    {
      label: "Book renders / s",
      value: fmt(snap?.bookRendersPerSec ?? null),
      hint: "Only when the visible ladder changed",
    },
    {
      label: "Renders / message",
      value: fmt(snap?.rendersPerMessage ?? null, 2),
      hint: "Ideal ≤ 1",
    },
    {
      label: "Coalesced / s",
      value: fmt(snap?.coalescedPerSec ?? null),
      hint: `Never drawn · dropped: ${fmt(snap?.invalidPerSec ?? null)} invalid, ${fmt(snap?.outOfOrderPerSec ?? null)} out of order`,
    },
  ];

  return (
    <section className={styles.panel} aria-label="Performance">
      <details>
        <summary className={styles.summary}>
          <span className={styles.name}>Performance</span>
          <span>{fmt(snap?.msgPerSec ?? null)} msg/s</span>
          <span>
            {fmt(snap?.latencyAvgMs ?? null, 1)} ms <span className={styles.wide}>latency</span>
          </span>
          <span>{fmt(snap?.fps ?? null)} FPS</span>
        </summary>
        <div className={styles.grid}>
          {stats.map((s) => (
            <div key={s.label} className={styles.stat}>
              <div className={styles.label}>{s.label}</div>
              <div className={styles.value}>{s.value}</div>
              <div className={styles.hint}>{s.hint}</div>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
