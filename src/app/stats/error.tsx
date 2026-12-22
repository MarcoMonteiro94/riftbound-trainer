"use client";

import styles from "./stats.module.css";

/** `/stats` error boundary: cópia clara, um retry, sem detalhes internos. */
export default function StatsError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  return (
    <main className={styles.page} data-testid="stats-page" data-state="error">
      <div className={styles.wrap}>
        <header className={styles.head}>
          <div className={styles.headIntro}>
            <h1>Meta stats</h1>
            <p>What people play, what wins, and how much the sample really tells you.</p>
          </div>
        </header>
        <section className={styles.errorState} role="alert" data-testid="stats-error">
          <h2>Couldn&apos;t load the stats</h2>
          <p>The server didn&apos;t answer. Your filters are kept.</p>
          <div className={styles.errorActions}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => reset()}
              data-testid="stats-retry"
            >
              Try again
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
