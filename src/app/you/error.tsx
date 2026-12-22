"use client";

import { TriangleAlert } from "lucide-react";
import { FullState } from "./you-message";
import { YouHeader } from "./you-header";
import styles from "./you.module.css";

/** `/you` error boundary: a mesma mensagem de "nada carregou", sem detalhes. */
export default function YouError({
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  return (
    <main className={styles.page} data-testid="you-page-error">
      <div className={styles.stack}>
        <YouHeader summary={null} />
        <FullState
          icon={TriangleAlert}
          alert
          testId="you-error"
          title="Couldn’t load your profile"
          text="Your matches are safe. It’s usually back in a moment."
          actions={
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => reset()}
              data-testid="you-page-retry"
            >
              Try again
            </button>
          }
        />
      </div>
    </main>
  );
}
