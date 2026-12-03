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
  // Selects only `status` and `source`: this component doesn't re-render on price messages.
  const status = useTickerStore((s) => s.status);
  const source = useTickerStore((s) => s.source);
  const label = source === "simulator" && status === "open" ? "Simulating" : LABELS[status];
  return (
    <span className={styles.badge} data-status={status} data-source={source} role="status">
      <span className={styles.dot} aria-hidden />
      {label}
    </span>
  );
}
