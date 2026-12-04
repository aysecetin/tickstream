import styles from "./AboutSection.module.css";

/** Why this demo exists. Turkish and English, like the footer. */
export function AboutSection() {
  return (
    <section id="about" className={styles.about} aria-label="About this demo">
      <div lang="tr">
        <h2>Bu demo neden var?</h2>
        <h3>Problem</h3>
        <p>
          Bir piyasa ekranına saniyede yüzlerce fiyat güncellemesi, üstelik dalgalar hâlinde gelir. Her mesajda
          ekranı yeniden çizmek, özellikle zayıf cihazlarda takılmaya ve gecikmiş fiyatlara yol açar.
        </p>
        <h3>Amaç</h3>
        <p>
          Yoğun veri altında hızlı kalan ve verinin canlı mı, bayat mı, simüle mi olduğunu açıkça söyleyen bir
          arayüzün nasıl kurulacağını göstermek. Bir frontend portfolyo projesi olarak geliştirildi.
        </p>
        <h3>Nasıl</h3>
        <p>
          Fiyatlar kare başına bir kez işlenir ve yalnızca değişen satır yeniden çizilir. Alım-satım ve portföy
          sanal parayladır; gerçek emir gönderilmez.
        </p>
      </div>
      <div lang="en">
        <h2>Why this demo exists</h2>
        <h3>Problem</h3>
        <p>
          A market screen gets hundreds of price updates per second, in bursts. Redrawing on every message causes
          jank and late prices, especially on slower devices.
        </p>
        <h3>Goal</h3>
        <p>
          To show how to build an interface that stays fast under that load and says plainly whether data is live,
          stale or simulated. Built as a frontend portfolio project.
        </p>
        <h3>How</h3>
        <p>
          Prices are applied once per frame and only the rows that changed re-render. Trading and the portfolio use
          play money; no real order is ever sent.
        </p>
        <p>
          <a href="https://github.com/aysecetin/tickstream">Source code and measurements on GitHub</a>
        </p>
      </div>
    </section>
  );
}
