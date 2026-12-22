"use client";

/**
 * Carregando de `/leaderboard` (#1133, #1300): as mesmas caixas e alturas da
 * tela pronta, para a troca não fazer a página pular.
 */
import { LeaderboardHeader } from "./leaderboard-header";
import styles from "./leaderboard.module.css";

const bone = (width: string, height: number, extra?: string) => (
  <span className={extra ? `${styles.sk} ${extra}` : styles.sk} style={{ width, height }} />
);

export function LeaderboardSkeleton({ slow = false }: { readonly slow?: boolean }) {
  return (
    <>
      {slow ? (
        <p className={`${styles.banner} ${styles.info}`} role="status">
          Still loading. This is taking longer than usual.
        </p>
      ) : null}
      <div
        role="status"
        aria-label="Loading leaderboard"
        aria-busy="true"
        data-testid="leaderboard-loading"
      >
        <div className={styles.btop} aria-hidden="true">
          <ol className={styles.podium}>
            {[2, 1, 3].map((slot) => (
              <li key={slot} className={`${styles.pd} ${styles[`p${slot}`]} ${styles.skp}`}>
                <span className={styles.pa}>{bone("100%", 240)}</span>
                <span className={styles.pb}>
                  {bone("70%", 16, styles.skName)}
                  {bone("45%", 22, styles.skPoints)}
                  {bone("55%", 12, styles.skNote)}
                </span>
              </li>
            ))}
          </ol>
          <div className={`${styles.mecard} ${styles.skCard}`}>
            <div className={styles.mt}>
              {bone("52px", 52)}
              <div>
                {bone("88px", 12, styles.skLabel)}
                {bone("120px", 22)}
              </div>
            </div>
            {bone("100%", 6)}
            {bone("100%", 44)}
            {bone("100%", 44)}
          </div>
        </div>
        <ul className={`panel ${styles.bl}`} aria-hidden="true">
          {Array.from({ length: 7 }, (_, index) => (
            <li
              key={index}
              className={`${styles.br} ${styles.skr}`}
              data-testid="leaderboard-skeleton-row"
            >
              {bone("24px", 14)}
              <span className={styles.who}>
                {bone("34px", 42)}
                {bone(`${100 + (index % 3) * 34}px`, 14)}
              </span>
              <span />
              {bone("48px", 14, styles.skEnd)}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

const noop = () => {};

/** `loading.tsx`: o topo e o esqueleto, antes de a tela montar. */
export function LeaderboardRouteSkeleton({ currentSeason }: { readonly currentSeason: string }) {
  return (
    <main className={styles.page}>
      <LeaderboardHeader
        titleSeason={currentSeason}
        season={currentSeason}
        seasons={[currentSeason]}
        legend=""
        legends={[]}
        search=""
        onSearch={noop}
        onLegend={noop}
        onSeason={noop}
      />
      <LeaderboardSkeleton />
    </main>
  );
}
