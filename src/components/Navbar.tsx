"use client";

import type { MouseEvent } from "react";
import { ConnectionBadge } from "./ConnectionBadge";
import { LanguageSwitch } from "./LanguageSwitch";
import { useT } from "@/store/locale-store";
import styles from "./Navbar.module.css";

/**
 * Section links on one page, not routes: the live connections stay mounted while you move
 * around. The connection badge stays visible wherever you've scrolled.
 */
const LINKS = [
  ["#markets", "markets"],
  ["#portfolio", "portfolio"],
  ["#history", "history"],
  ["#trade", "trade"],
  ["#alerts", "alerts"],
  ["#about", "about"],
] as const;

/** The brand scrolls back to the top. No reload, and nothing else changes. */
function scrollToTop(e: MouseEvent) {
  e.preventDefault();
  history.replaceState(null, "", location.pathname);
  window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

export function Navbar() {
  const t = useT();
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <h1 className={styles.brand}>
          <a href="#top" onClick={scrollToTop}>
            Tickstream
          </a>
        </h1>
        <nav className={styles.nav} aria-label={t.nav.sections}>
          {LINKS.map(([href, key]) => (
            <a key={href} href={href}>
              {t.nav[key]}
            </a>
          ))}
        </nav>
        <div className={styles.status}>
          <LanguageSwitch />
          <ConnectionBadge />
        </div>
      </div>
    </header>
  );
}
