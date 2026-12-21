/**
 * Skeletons de `/stats` (#1133): mesma estrutura/altura dos blocos carregados
 * para evitar CLS; `aria-busy` + status para leitores de ecrã.
 */
import styles from "./stats.module.css";

export function StatsBodySkeleton() {
  return (
    <div className={styles.skeletonBody} aria-busy="true" data-testid="stats-loading">
      <p className={styles.srOnly} role="status">
        Loading global stats…
      </p>
      <div className={styles.skeletonFilters} aria-hidden="true" />
      <div className={styles.skeletonCards} aria-hidden="true">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className={styles.skeletonCard} />
        ))}
      </div>
      <div className={styles.skeletonTable} aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className={styles.skeletonRow} data-testid="stats-skeleton-row" />
        ))}
      </div>
    </div>
  );
}

export function StatsRouteSkeleton() {
  return (
    <main className={styles.page}>
      <div className={styles.pageInner}>
        <div className={styles.head} aria-hidden="true">
          <div className={styles.headCopy}>
            <div className={styles.skeletonTitle} />
            <div className={styles.skeletonSubtitle} />
          </div>
        </div>
        <StatsBodySkeleton />
      </div>
    </main>
  );
}
