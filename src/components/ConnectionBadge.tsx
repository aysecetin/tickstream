"use client";

import type { ConnectionStatus } from "@/lib/feed/source";
import { useTickerStore } from "@/store/ticker-store";
import styles from "./Dashboard.module.css";

const LABELS: Record<ConnectionStatus, string> = {
  idle: "Idle",
  connecting: "Connecting…",
  open: "Live",
  closed: "Disconnected",
};

export function ConnectionBadge() {
  // Selects only `status`: this component doesn't re-render on price messages.
  const status = useTickerStore((s) => s.status);
  return (
    <span className={styles.badge} data-status={status} role="status">
      <span className={styles.dot} aria-hidden />
      {LABELS[status]}
    </span>
  );
}
