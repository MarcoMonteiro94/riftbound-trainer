import styles from "./leaderboard.module.css";

/** `/leaderboard` loading: skeleton with the same structure/height as the loaded page. */
export default function LeaderboardLoading() {
  return (
    <main className={styles.page} aria-busy="true" data-testid="leaderboard-loading">
      <p className={styles.srOnly} role="status">
        Loading leaderboard…
      </p>
      <div className={styles.pageInner}>
        <div className={styles.head}>
          <div className={styles.headCopy}>
            <div className={styles.skeletonTitle} />
            <div className={styles.skeletonSubtitle} />
          </div>
          <div className={styles.skeletonForm} />
        </div>
        <div className={styles.skeletonPanel} />
        <div className={styles.skeletonTable}>
          {Array.from({ length: 8 }, (_, index) => (
            <div
              key={index}
              className={styles.skeletonRow}
              data-testid="leaderboard-skeleton-row"
            />
          ))}
        </div>
      </div>
    </main>
  );
}
