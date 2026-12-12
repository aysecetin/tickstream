"use client";

import { useEffect, useState } from "react";
import { useTickerStore } from "@/store/ticker-store";
import { useT } from "@/store/locale-store";
import styles from "./Dashboard.module.css";

/** After this long without a live connection, tell the user and offer the simulator. */
const UNREACHABLE_AFTER_MS = 5_000;

/**
 * Shown only when Coinbase has been unreachable for a while. Time-based on purpose:
 * the "Drop connection" demo recovers in ~1 s and shouldn't flash a warning.
 * While the connection is live, this component runs no timer.
 */
export function ConnectionHelp() {
  const t = useT();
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
        {t.notices.unreachable}
      </span>
      <button type="button" className={styles.noticeButton} onClick={() => setSource("simulator")}>
        {t.notices.toSimulator}
      </button>
    </div>
  );
}
