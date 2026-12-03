"use client";

import { useTickSource } from "@/hooks/useTickSource";
import { useTickerStore } from "@/store/ticker-store";
import { ConnectionBadge } from "./ConnectionBadge";
import { PerfPanel } from "./PerfPanel";
import { SourceControls } from "./SourceControls";
import styles from "./Dashboard.module.css";
import { Watchlist } from "./Watchlist";

export function Dashboard() {
  useTickSource();
  const lastError = useTickerStore((s) => s.lastError);

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.title}>Tickstream</h1>
        <ConnectionBadge />
      </header>
      <SourceControls />
      <PerfPanel />
      {lastError && <p className={styles.error}>{lastError}</p>}
      <Watchlist />
    </main>
  );
}
