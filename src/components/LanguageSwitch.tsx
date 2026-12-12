"use client";

import { useEffect } from "react";
import { type Locale, rehydrateLocaleStore, useLocaleStore, useT } from "@/store/locale-store";
import styles from "./Navbar.module.css";

const LOCALES: ReadonlyArray<{ id: Locale; label: string; name: string }> = [
  { id: "tr", label: "TR", name: "Türkçe" },
  { id: "en", label: "EN", name: "English" },
];

/** TR / EN. Also keeps <html lang> in step, for screen readers and Turkish upper-casing (i → İ). */
export function LanguageSwitch() {
  const t = useT();
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);

  useEffect(() => rehydrateLocaleStore(), []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <div className={styles.language} role="group" aria-label={t.nav.language}>
      {LOCALES.map((l) => (
        <button key={l.id} type="button" title={l.name} aria-pressed={locale === l.id} onClick={() => setLocale(l.id)}>
          {l.label}
        </button>
      ))}
    </div>
  );
}
