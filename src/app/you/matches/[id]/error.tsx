"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { FullState } from "../../you-message";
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
      <div className={styles.stack}>
        <h1 className={styles.sr}>Match</h1>
        <FullState
          icon={TriangleAlert}
          alert
          testId="you-match-error"
          title="Couldn’t load this match"
          text="Your matches are safe. It’s usually back in a moment."
          actions={
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => reset()}
                data-testid="you-match-page-retry"
              >
                Try again
              </button>
              <Link href="/you" className="btn btn-secondary">
                All your matches
              </Link>
            </>
          }
        />
      </div>
    </main>
  );
}
