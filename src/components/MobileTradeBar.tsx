"use client";

import { useEffect, useState } from "react";
import { useT } from "@/store/locale-store";
import styles from "./FirstVisit.module.css";

/**
 * Small screens stack everything, so the trade panel is far down: a bar at the bottom jumps to it.
 * Gone while the panel is on screen, where it would only cover the panel's own buttons.
 */
export function MobileTradeBar() {
  const t = useT();
  const [atTrade, setAtTrade] = useState(false);

  useEffect(() => {
    const panel = document.getElementById("trade");
    if (!panel) return;
    // The bottom margin is the bar's own height: a panel hidden behind it doesn't count as seen.
    const observer = new IntersectionObserver(([entry]) => setAtTrade(entry!.isIntersecting), {
      rootMargin: "0px 0px -80px 0px",
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  if (atTrade) return null;
  return (
    <div className={styles.bar}>
      <a className={styles.barLink} href="#trade">
        {t.mobileBar}
      </a>
    </div>
  );
}
