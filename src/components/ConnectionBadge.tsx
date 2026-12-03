"use client";

import { useEffect, useState } from "react";
import type { ConnectionStatus, ReconnectInfo } from "@/lib/feed/source";
import { useTickerStore } from "@/store/ticker-store";
import styles from "./Dashboard.module.css";

const LABELS: Record<ConnectionStatus, string> = {
  idle: "Idle",
  connecting: "Connecting…",
  open: "Live",
  reconnecting: "Reconnecting",
  closed: "Disconnected",
};

/**
 * Seconds until the next attempt. The timer only runs while reconnecting;
 * in the "Live" state this component does no extra work.
 */
function useSecondsUntil(info: ReconnectInfo | null): number | null {
  // The clock isn't read during render (Next.js prerender would freeze that value);
  // it's only read inside the timer. The first frame is covered by the lower bound below.
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!info) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [info]);
  if (!info) return null;
  // `now` may be 0 or stale until the first interval tick. The retry was scheduled at
  // (retryAt − retryInMs), so "now" can't be earlier than that.
  const effectiveNow = Math.max(now, info.retryAt - info.retryInMs);
  return Math.max(0, Math.ceil((info.retryAt - effectiveNow) / 1000));
}

export function ConnectionBadge() {
  // Selects only status/source/reconnect: price messages don't re-render this component.
  const status = useTickerStore((s) => s.status);
  const source = useTickerStore((s) => s.source);
  const reconnect = useTickerStore((s) => s.reconnect);
  const seconds = useSecondsUntil(reconnect);

  let label = LABELS[status];
  if (source === "simulator" && status === "open") label = "Simulating";
  if (status === "reconnecting" && reconnect) {
    label = `Reconnecting in ${seconds ?? 0}s · attempt ${reconnect.attempt}`;
  }

  return (
    <span
      className={styles.badge}
      data-status={status}
      data-source={source}
      role="status"
      aria-live="polite"
    >
      <span className={styles.dot} aria-hidden />
      {label}
    </span>
  );
}
