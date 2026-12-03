"use client";

import { useEffect, useState } from "react";
import { useTickerStore } from "@/store/ticker-store";
import styles from "./Dashboard.module.css";

/** After this long without a live connection, tell the user and offer the simulator. */
const UNREACHABLE_AFTER_MS = 5_000;

/**
 * Shown only when Coinbase has been unreachable for a while. Time-based on purpose:
 * the "Drop connection" demo recovers in ~1 s and shouldn't flash a warning.
 * While the connection is live, this component runs no timer.
 */
export function ConnectionHelp() {
  const offlineSince = useTickerStore((s) => (s.source === "coinbase" ? s.offlineSince : null));
  const setSource = useTickerStore((s) => s.setSource);

  // The clock is only read inside the timer, never during render (Next.js prerender).
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (offlineSince === null) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [offlineSince]);

  if (offlineSince === null || now - offlineSince < UNREACHABLE_AFTER_MS) return null;

  return (
    <div className={styles.notice} role="alert">
      <span>
        Can&apos;t reach Coinbase right now. Still retrying automatically; you can explore the
        app with simulated data meanwhile.
      </span>
      <button type="button" className={styles.noticeButton} onClick={() => setSource("simulator")}>
        Switch to simulator
      </button>
    </div>
  );
}
