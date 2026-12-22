/**
 * Skeleton de rota de `/stats` (#1290): mesmo formato do carregamento inicial
 * (cabeçalho + busca + linhas de 62px) para não deslocar a página.
 */
import styles from "./stats.module.css";

export function StatsRouteSkeleton() {
  return (
    <main className={styles.page} data-testid="stats-page" data-state="loading">
      <div className={styles.wrap}>
        <header className={styles.head}>
          <div className={styles.headIntro}>
            <h1>Meta stats</h1>
            <p>What people play, what wins, and how much the sample really tells you.</p>
          </div>
        </header>
        <div className={styles.view} aria-busy="true">
          <p className={styles.srOnly} role="status">
            Loading stats…
          </p>
          <div className={styles.tools} aria-hidden="true">
            <span className={styles.sk} style={{ width: "min(300px, 100%)", height: 44 }} />
          </div>
          <div className={styles.panelbox} aria-hidden="true" data-testid="stats-loading">
            {Array.from({ length: 9 }, (_, index) => (
              <div key={index} className={styles.skRow}>
                <span className={styles.sk} style={{ width: 36, height: 50 }} />
                <span className={styles.skFill}>
                  <span
                    className={styles.sk}
                    style={{ width: 90 + (index % 3) * 30, height: 14 }}
                  />
                </span>
                <span className={styles.sk} style={{ width: 80, height: 14 }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
