"use client";

import { useTickSource } from "@/hooks/useTickSource";
import { useTickerStore } from "@/store/ticker-store";
import { ConnectionBadge } from "./ConnectionBadge";
import { ConnectionHelp } from "./ConnectionHelp";
import { DetailPanel } from "./DetailPanel";
import { StaleNotice } from "./StaleNotice";
import { OrderBookPanel } from "./OrderBookPanel";
import { PerfPanel } from "./PerfPanel";
import { SourceControls } from "./SourceControls";
import styles from "./Dashboard.module.css";
import { Watchlist } from "./Watchlist";

export function Dashboard() {
  useTickSource();
  const lastError = useTickerStore((s) => s.lastError);
  const simulated = useTickerStore((s) => s.source === "simulator");

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.title}>Tickstream</h1>
        <ConnectionBadge />
      </header>
      <SourceControls />
      <PerfPanel />
      <ConnectionHelp />
      {lastError && <p className={styles.error}>{lastError}</p>}
      {simulated && (
        <p className={styles.simulatedLabel}>
          Simulated data: prices are generated in your browser, not real market prices.
        </p>
      )}
      <StaleNotice />
      <div className={styles.workspace}>
        <Watchlist />
        <div className={styles.side}>
          <DetailPanel />
          <OrderBookPanel />
        </div>
      </div>
    </main>
  );
}
