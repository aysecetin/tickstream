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

export function Navbar() {
  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <h1 className={styles.brand}>Tickstream</h1>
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
