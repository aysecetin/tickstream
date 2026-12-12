"use client";

import { useEffect, useState } from "react";
import type { PerfSnapshot } from "@/lib/perf/monitor";
import { startFrameCounter, takeSnapshot } from "@/lib/perf/runtime";
import { useT } from "@/store/locale-store";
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
  const t = useT();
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
    { label: t.perf.messages, value: fmt(snap?.msgPerSec ?? null), hint: t.perf.messagesHint },
    {
      label: t.perf.latency,
      value: `${fmt(snap?.latencyAvgMs ?? null, 1)} ms`,
      hint: t.perf.latencyHint(fmt(snap?.latencyP95Ms ?? null, 1), fmt(snap?.latencyMaxMs ?? null, 0)),
    },
    {
      label: "FPS",
      value: fmt(snap?.fps ?? null),
      hint: t.perf.frames(fmt(snap?.worstFrameMs ?? null, 0)),
    },
    {
      label: t.perf.mainThread,
      value: `${fmt(snap ? snap.busyMsPerSec / 10 : null, 1)} %`,
      hint: t.perf.mainThreadHint(fmt(snap?.busyMsPerSec ?? null, 0)),
    },
    {
      label: t.perf.rowRenders,
      value: fmt(snap?.rowRendersPerSec ?? null),
      hint: t.perf.rowRendersHint,
    },
    {
      label: t.perf.bookRenders,
      value: fmt(snap?.bookRendersPerSec ?? null),
      hint: t.perf.bookRendersHint,
    },
    {
      label: t.perf.perMessage,
      value: fmt(snap?.rendersPerMessage ?? null, 2),
      hint: t.perf.perMessageHint,
    },
    {
      label: t.perf.coalesced,
      value: fmt(snap?.coalescedPerSec ?? null),
      hint: t.perf.coalescedHint(fmt(snap?.invalidPerSec ?? null), fmt(snap?.outOfOrderPerSec ?? null)),
    },
  ];

  return (
    <section className={styles.panel} aria-label={t.perf.title}>
      <details>
        <summary className={styles.summary}>
          <span className={styles.name}>{t.perf.title}</span>
          <span>{fmt(snap?.msgPerSec ?? null)} msg/s</span>
          <span>
            {fmt(snap?.latencyAvgMs ?? null, 1)} ms <span className={styles.wide}>{t.perf.latencyWord}</span>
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
