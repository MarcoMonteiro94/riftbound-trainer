"use client";

import Link from "next/link";
import styles from "./you.module.css";

/** `/you` error boundary: copy clara, um retry primário, sem internals. */
export default function YouError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  return (
    <main className={styles.page} data-testid="you-page-error">
      <div className={styles.pageInner}>
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <p className={`overline ${styles.kicker}`}>Profile</p>
            <h1 className={styles.title}>You</h1>
          </div>
        </header>
        <section className={styles.errorState} role="alert">
          <h2 className={styles.errorTitle}>Couldn&apos;t load your stats</h2>
          <p className={styles.muted}>
            Your stats and match history are unavailable right now. Try again in a moment.
          </p>
          <div className={styles.errorActions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => reset()}
              data-testid="you-page-retry"
            >
              Try again
            </button>
            <Link href="/play" className="btn btn-secondary">
              Back to Play
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
