"use client";

import { useLocaleStore } from "@/store/locale-store";
import styles from "./AboutSection.module.css";

/** Measured before/after numbers, same as the README's Results table. */
const RESULTS = [
  { tr: ["FPS", "8,5–10", "59,6–60"], en: ["FPS", "8.5–10", "59.6–60"] },
  { tr: ["Gecikme", "430 ms", "19–27 ms"], en: ["Latency", "430 ms", "19–27 ms"] },
  { tr: ["Mesaj başına satır render", "20", "0,5–0,6"], en: ["Row renders per message", "20", "0.5–0.6"] },
] as const;

const COPY = {
  tr: {
    title: "Ne yaptım, neyi çözdüm?",
    problemTitle: "Problem",
    problem:
      "Bir piyasa ekranına saniyede yüzlerce fiyat güncellemesi gelir. Her mesajda ekranı yeniden çizmek, özellikle zayıf cihazlarda takılmaya ve gecikmiş fiyatlara yol açar.",
    workTitle: "Ne yaptım",
    work: "Önce en basit hâlini (naif sürüm) yazıp ölçtüm. Sonra güncellemeleri kare başına bire indirdim ve yalnızca değişen satırın çizilmesini sağladım. Üzerine canlı emir defteri, grafik, fiyat alarmları, sanal parayla alım-satım ve portföy ekledim. Gerçek emir gönderilmez.",
    resultsTitle: "Çıktılar",
    caption: "6× yavaşlatılmış CPU, saniyede 1000 simüle mesaj",
    columns: ["Ölçüm", "Önce", "Sonra"],
    source: "Kaynak kodu ve ölçümler GitHub'da",
  },
  en: {
    title: "What I built and what it solves",
    problemTitle: "Problem",
    problem:
      "A market screen gets hundreds of price updates per second. Redrawing on every message causes jank and late prices, especially on slower devices.",
    workTitle: "What I did",
    work: "I built the simplest (naive) version first and measured it. Then I applied updates once per frame and made only the changed row re-render. On top of that I added a live order book, a chart, price alerts, play-money trading and a portfolio. No real order is ever sent.",
    resultsTitle: "Results",
    caption: "6× slowed CPU, 1000 simulated messages per second",
    columns: ["Metric", "Before", "After"],
    source: "Source code and measurements on GitHub",
  },
} as const;

/** The case study in short: problem, what was done, measured outcome. In the chosen language. */
export function AboutSection() {
  const locale = useLocaleStore((s) => s.locale);
  return (
    <section id="about" className={styles.about} aria-label={locale === "tr" ? "Bu demo hakkında" : "About this demo"}>
      {([locale] as const).map((lang) => {
        const t = COPY[lang];
        return (
          <div key={lang} lang={lang}>
            <h2>{t.title}</h2>
            <h3>{t.problemTitle}</h3>
            <p>{t.problem}</p>
            <h3>{t.workTitle}</h3>
            <p>{t.work}</p>
            <h3>{t.resultsTitle}</h3>
            <p>{t.caption}</p>
            <table>
              <thead>
                <tr>
                  {t.columns.map((c) => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {RESULTS.map((r) => {
                  const [metric, before, after] = r[lang];
                  return (
                    <tr key={metric}>
                      <th scope="row">{metric}</th>
                      <td>{before}</td>
                      <td>{after}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p>
              <a href="https://github.com/aysecetin/tickstream">{t.source}</a>
            </p>
          </div>
        );
      })}
    </section>
  );
}
