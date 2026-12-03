"use client";

import { useEffect, useState } from "react";
import { selectStaleSince, useTickerStore } from "@/store/ticker-store";
import styles from "./Dashboard.module.css";

const GRACE_SECONDS = 2;

/**
 * "These prices aren't live": shown from the moment the connection drops while data is on
 * screen, until it's back. Runs a 1 s timer only while stale.
 */
export function StaleNotice() {
  const staleSince = useTickerStore(selectStaleSince);
  // The clock is only read inside the timer, never during render (Next.js prerender).
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (staleSince === null) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [staleSince]);

  if (staleSince === null) return null;
  const seconds = Math.max(0, Math.round((Math.max(now, staleSince) - staleSince) / 1000));
  // The "Drop connection" demo recovers in ~1 s: the dimmed prices say enough, no banner.
  if (seconds < GRACE_SECONDS) return null;
  return (
    <p className={styles.staleNotice} role="status">
      Prices paused: last live update {seconds}s ago. Showing the last known values until the
      connection is back.
    </p>
  );
}
