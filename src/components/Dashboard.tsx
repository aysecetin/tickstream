"use client";

import { useAlertWatcher } from "@/hooks/useAlertWatcher";
import { useLimitOrderWatcher } from "@/hooks/useLimitOrderWatcher";
import { useTickSource } from "@/hooks/useTickSource";
import { useTickerStore } from "@/store/ticker-store";
import { AlertsPanel } from "./AlertsPanel";
import { AlertToasts } from "./AlertToasts";
import { AboutSection } from "./AboutSection";
import { ConnectionHelp } from "./ConnectionHelp";
import { DetailPanel } from "./DetailPanel";
import { HowToTry } from "./HowToTry";
import { StaleNotice } from "./StaleNotice";
import { MarketPanels } from "./MarketPanels";
import { MobileTradeBar } from "./MobileTradeBar";
import { Navbar } from "./Navbar";
import { PerfPanel } from "./PerfPanel";
import { PortfolioPanel, PortfolioSummary } from "./PortfolioPanel";
import { SourceControls } from "./SourceControls";
import { TradeHistoryPanel } from "./TradeHistoryPanel";
import { useT } from "@/store/locale-store";
import styles from "./Dashboard.module.css";
import { Watchlist } from "./Watchlist";

export function Dashboard() {
  const t = useT();
  useTickSource();
  useAlertWatcher();
  useLimitOrderWatcher();
  const lastError = useTickerStore((s) => s.lastError);
  const simulated = useTickerStore((s) => s.source === "simulator");

  return (
    <>
      <Navbar />
      <main className={styles.main}>
        <HowToTry />
        <SourceControls />
        <PerfPanel />
        <ConnectionHelp />
        {lastError && <p className={styles.error}>{lastError}</p>}
        {simulated && (
          <p className={styles.simulatedLabel}>
            {t.notices.simulated}
          </p>
        )}
        <StaleNotice />
        <div className={styles.workspace}>
          <div className={styles.primary}>
            <PortfolioSummary />
            <div id="markets">
              <Watchlist />
            </div>
            <PortfolioPanel />
            <TradeHistoryPanel />
          </div>
          <div className={styles.side}>
            <DetailPanel />
            <MarketPanels>
              <AlertsPanel />
            </MarketPanels>
          </div>
        </div>
        <AboutSection />
        <footer className={styles.footer}>
          <p>
            <strong>Demo / portfolio project.</strong> Prices come from Coinbase&apos;s free public feed and may be
            delayed or incomplete; simulator prices are not real. Nothing here is investment advice.
          </p>
          <p lang="tr">
            Bu site bir portfolyo demosudur. Fiyatlar Coinbase&apos;in ücretsiz, herkese açık verisinden gelir; gecikmeli
            veya eksik olabilir. Simülatördeki fiyatlar gerçek değildir. Yatırım tavsiyesi değildir.
          </p>
          <p className={styles.copyright} lang="tr">© 2026 Ayşe Çetin. Tüm hakları saklıdır.</p>
        </footer>
        <AlertToasts />
        <MobileTradeBar />
      </main>
    </>
  );
}
