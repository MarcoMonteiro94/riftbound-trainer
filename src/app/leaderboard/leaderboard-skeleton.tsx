/**
 * Skeletons de `/leaderboard` (#1133): mesma estrutura/altura dos blocos
 * carregados para evitar CLS; `aria-busy` + status para leitores de ecrã.
 */
import styles from "./leaderboard.module.css";

export function LeaderboardBodySkeleton() {
  return (
    <div className={styles.skeletonBody} aria-busy="true" data-testid="leaderboard-loading">
      <p className={styles.srOnly} role="status">
        Loading leaderboard…
      </p>
      <div className={styles.skeletonPanel} aria-hidden="true" />
      <div className={styles.skeletonTable} aria-hidden="true">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className={styles.skeletonRow} data-testid="leaderboard-skeleton-row" />
        ))}
      </div>
    </div>
  );
}

export function LeaderboardRouteSkeleton() {
  return (
    <main className={styles.page}>
      <div className={styles.pageInner}>
        <div className={styles.head} aria-hidden="true">
          <div className={styles.headCopy}>
            <div className={styles.skeletonTitle} />
            <div className={styles.skeletonSubtitle} />
          </div>
          <div className={styles.skeletonForm} />
        </div>
        <LeaderboardBodySkeleton />
      </div>
    </main>
  );
}
