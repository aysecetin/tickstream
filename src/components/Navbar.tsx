"use client";

import type { MouseEvent } from "react";
import { PRODUCT_IDS } from "@/lib/feed/products";
import { useTickerStore } from "@/store/ticker-store";
import { ConnectionBadge } from "./ConnectionBadge";
import styles from "./Navbar.module.css";

/**
 * Section links on one page, not routes: the live connections stay mounted while you move
 * around. The connection badge stays visible wherever you've scrolled.
 */
const LINKS = [
  ["#markets", "Markets"],
  ["#portfolio", "Portfolio"],
  ["#trade", "Trade"],
  ["#alerts", "Alerts"],
  ["#about", "About"],
] as const;

/**
 * The brand goes back to the default view without reloading: top of the page, first pair,
 * Coinbase data. The simulated account and alerts are left alone.
 */
function goHome(e: MouseEvent) {
  e.preventDefault();
  const { selectProduct, setSource } = useTickerStore.getState();
  setSource("coinbase");
  selectProduct(PRODUCT_IDS[0]);
  history.replaceState(null, "", location.pathname);
  window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

export function Navbar() {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <h1 className={styles.brand}>
          <a href="#top" onClick={goHome}>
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
