"use client";

import { useState, useSyncExternalStore } from "react";
import { safeLocalStorage } from "@/lib/safe-storage";
import styles from "./FirstVisit.module.css";

const KEY = "tickstream-howto-dismissed";
const noSubscription = () => () => {};

/** A short "what can I do here?" box, shown until it's closed once in this browser. */
export function HowToTry() {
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
        How to try it
      </h2>
      <ol className={styles.steps}>
        <li>
          <a href="#markets">Pick a coin</a>
        </li>
        <li>
          <a href="#trade">Buy it</a> with play money
        </li>
        <li>
          <a href="#portfolio">Watch your profit or loss</a>
        </li>
      </ol>
      <button type="button" className={styles.close} aria-label="Close how to try it" onClick={close}>
        ×
      </button>
    </section>
  );
}
