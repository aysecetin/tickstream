"use client";

import { useState, useSyncExternalStore } from "react";
import { safeLocalStorage } from "@/lib/safe-storage";
import { useT } from "@/store/locale-store";
import styles from "./FirstVisit.module.css";

const KEY = "tickstream-howto-dismissed";
const noSubscription = () => () => {};

/** A short "what can I do here?" box, shown until it's closed once in this browser. */
export function HowToTry() {
  const t = useT();
  // The server can't know, so it renders nothing; the browser decides after hydration.
  const seen = useSyncExternalStore(
    noSubscription,
    () => safeLocalStorage().getItem(KEY) !== null,
    () => true,
  );
  const [closed, setClosed] = useState(false);
  if (seen || closed) return null;

  const close = () => {
    try {
      void safeLocalStorage().setItem(KEY, "1");
    } catch {
      // storage full: the box comes back next visit
    }
    setClosed(true);
  };

  return (
    <section className={styles.howTo} aria-labelledby="howto-title">
      <h2 id="howto-title" className={styles.title}>
        {t.howTo.title}
      </h2>
      <ol className={styles.steps}>
        <li>
          <a href="#markets">{t.howTo.pick}</a>
        </li>
        <li>
          <a href="#trade">{t.howTo.buy}</a>
          {t.howTo.buyRest}
        </li>
        <li>
          <a href="#portfolio">{t.howTo.watch}</a>
        </li>
      </ol>
      <button type="button" className={styles.close} aria-label={t.howTo.close} onClick={close}>
        ×
      </button>
    </section>
  );
}
