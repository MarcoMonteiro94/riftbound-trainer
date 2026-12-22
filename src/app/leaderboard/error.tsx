"use client";

import { LeaderboardMessage } from "./leaderboard-view";
import styles from "./leaderboard.module.css";

/** `/leaderboard` error boundary: clear copy, one retry, no internals. */
export default function LeaderboardError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  return (
    <main className={styles.page} data-testid="leaderboard-error">
      <header className={styles.lhd}>
        <h1>Leaderboard</h1>
      </header>
      <LeaderboardMessage
        alert
        icon="cup"
        testId="leaderboard-error-panel"
        title="Couldn’t load the leaderboard"
        actions={
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => reset()}
            data-testid="leaderboard-retry"
          >
            Try again
          </button>
        }
      >
        Something went wrong on this page. Try again in a moment.
      </LeaderboardMessage>
    </main>
  );
}
