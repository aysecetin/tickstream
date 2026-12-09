"use client";

import type { MouseEvent } from "react";
import { ConnectionBadge } from "./ConnectionBadge";
import styles from "./Navbar.module.css";

/**
 * Section links on one page, not routes: the live connections stay mounted while you move
 * around. The connection badge stays visible wherever you've scrolled.
 */
const LINKS = [
  ["#markets", "Markets"],
  ["#portfolio", "Portfolio"],
  ["#history", "History"],
  ["#trade", "Trade"],
  ["#alerts", "Alerts"],
  ["#about", "About"],
] as const;

/** The brand scrolls back to the top. No reload, and nothing else changes. */
function scrollToTop(e: MouseEvent) {
  e.preventDefault();
  history.replaceState(null, "", location.pathname);
  window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

export function Navbar() {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <h1 className={styles.brand}>
          <a href="#top" onClick={scrollToTop}>
            Tickstream
          </a>
        </h1>
        <nav className={styles.nav} aria-label="Sections">
          {LINKS.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
        <div className={styles.status}>
          <ConnectionBadge />
        </div>
      </div>
    </header>
  );
}
