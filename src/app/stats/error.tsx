"use client";

import Link from "next/link";
import styles from "./stats.module.css";

/** `/stats` error boundary: cópia clara, um retry primário, sem detalhes internos. */
export default function StatsError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  return (
    <main className={styles.page} data-testid="stats-error">
      <div className={styles.pageInner}>
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <p className={`overline ${styles.kicker}`}>Community</p>
            <h1 className={styles.title}>Global stats</h1>
          </div>
        </header>
        <section className={styles.errorState} role="alert">
          <h2 className={styles.errorTitle}>Couldn&apos;t load global stats</h2>
          <p className={styles.muted}>
            The statistics are unavailable right now. Try again in a moment.
          </p>
          <div className={styles.errorActions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => reset()}
              data-testid="stats-retry"
            >
              Try again
            </button>
            <Link href="/" className="btn btn-secondary">
              Back to Home
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
