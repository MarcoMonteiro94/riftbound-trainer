"use client";

import Link from "next/link";
import styles from "./leaderboard.module.css";

/** `/leaderboard` error boundary: clear copy, one primary retry, no internals. */
export default function LeaderboardError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  return (
    <main className={styles.page} data-testid="leaderboard-error">
      <div className={styles.pageInner}>
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <p className={`overline ${styles.kicker}`}>Ranked</p>
            <h1 className={styles.title}>Leaderboard</h1>
          </div>
        </header>
        <section className={styles.errorState} role="alert">
          <h2 className={styles.errorTitle}>Couldn&apos;t load the leaderboard</h2>
          <p className={styles.muted}>
            The rankings are unavailable right now. Try again in a moment.
          </p>
          <div className={styles.errorActions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => reset()}
              data-testid="leaderboard-retry"
            >
              Try again
            </button>
            <Link href="/online" className="btn btn-secondary">
              Back to Play online
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
