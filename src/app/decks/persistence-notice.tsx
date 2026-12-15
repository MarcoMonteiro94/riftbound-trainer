"use client";

import { useRouter } from "next/navigation";
import { DECKS_UNAVAILABLE_MESSAGE, DECKS_UNAVAILABLE_NOTE } from "./messages";
import styles from "./decks.module.css";

/** Honest unavailable state for saved decks when the local database is not connected. */
export function PersistenceNotice({ testId = "persistence-unavailable" }: { testId?: string }) {
  const router = useRouter();
  return (
    <div className={styles.notice} role="status" data-testid={testId}>
      <p className={styles.noticeTitle}>{DECKS_UNAVAILABLE_MESSAGE}</p>
      <div className={styles.noticeRow}>
        <button type="button" className={styles.noticeButton} onClick={() => router.refresh()}>
          Retry
        </button>
        <p className={styles.noticeNote}>
          {DECKS_UNAVAILABLE_NOTE}{" "}
          <a
            href="https://github.com/MarcoMonteiro94/riftbound-trainer/blob/main/README.md"
            className={styles.noticeLink}
          >
            README
          </a>{" "}
          ·{" "}
          <a
            href="https://github.com/MarcoMonteiro94/riftbound-trainer/blob/main/.env.example"
            className={styles.noticeLink}
          >
            .env.example
          </a>
        </p>
      </div>
    </div>
  );
}
