"use client";

import { useEffect, useState } from "react";
import { selectStaleSince, useTickerStore } from "@/store/ticker-store";
import styles from "./Dashboard.module.css";

const GRACE_SECONDS = 2;

/**
 * Pure: seconds to show in the notice, or null for "no notice". `now` is 0 before the first
 * timer tick (the clock isn't read during render), which counts as 0 s.
 * The "Drop connection" demo recovers in ~1 s: the dimmed prices say enough, no banner.
 */
export function staleNoticeSeconds(staleSince: number | null, now: number): number | null {
  if (staleSince === null) return null;
  const seconds = Math.max(0, Math.round((Math.max(now, staleSince) - staleSince) / 1000));
  return seconds < GRACE_SECONDS ? null : seconds;
}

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

  const seconds = staleNoticeSeconds(staleSince, now);
  if (seconds === null) return null;
  return (
    <p className={styles.staleNotice} role="status">
      Prices paused: last live update {seconds}s ago. Showing the last known values until the
      connection is back.
    </p>
  );
}
