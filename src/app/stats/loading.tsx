import styles from "./stats.module.css";

/** `/stats` loading: skeleton com a mesma estrutura/altura do estado carregado. */
export default function StatsLoading() {
  return (
    <main className={styles.page} aria-busy="true" data-testid="stats-loading">
      <p className={styles.srOnly} role="status">
        Loading global stats…
      </p>
      <div className={styles.pageInner}>
        <div className={styles.head}>
          <div className={styles.headCopy}>
            <div className={styles.skeletonTitle} />
            <div className={styles.skeletonSubtitle} />
          </div>
        </div>
        <div className={styles.skeletonFilters} />
        <div className={styles.skeletonCards}>
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className={styles.skeletonCard} />
          ))}
        </div>
        <div className={styles.skeletonTable}>
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className={styles.skeletonRow} data-testid="stats-skeleton-row" />
          ))}
        </div>
      </div>
    </main>
  );
}
