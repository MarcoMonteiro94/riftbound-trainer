"use client";

import Link from "next/link";
import styles from "../../you.module.css";

/** `/you/matches/[id]` error boundary: mensagem clara e retry. */
export default function YouMatchError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  return (
    <main className={styles.page} data-testid="you-match-page-error">
      <div className={styles.pageInner}>
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <p className={`overline ${styles.kicker}`}>Match detail</p>
            <h1 className={styles.title}>Match detail</h1>
          </div>
        </header>
        <section className={styles.errorState} role="alert">
          <h2 className={styles.errorTitle}>Couldn&apos;t load this match</h2>
          <p className={styles.muted}>
            The match details are unavailable right now. Try again in a moment.
          </p>
          <div className={styles.errorActions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => reset()}
              data-testid="you-match-page-retry"
            >
              Try again
            </button>
            <Link href="/you" className="btn btn-secondary">
              Back to your stats
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
