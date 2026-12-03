"use client";

import { useCoinbaseFeed } from "@/hooks/useCoinbaseFeed";
import { useTickerStore } from "@/store/ticker-store";
import { ConnectionBadge } from "./ConnectionBadge";
import styles from "./Dashboard.module.css";
import { Watchlist } from "./Watchlist";

export function Dashboard() {
  useCoinbaseFeed();
  const lastError = useTickerStore((s) => s.lastError);

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.title}>Tickstream</h1>
        <ConnectionBadge />
      </header>
      {lastError && <p className={styles.error}>{lastError}</p>}
      <Watchlist />
    </main>
  );
}
