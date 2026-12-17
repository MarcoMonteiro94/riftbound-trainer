"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DECKS_UNAVAILABLE_MESSAGE } from "./messages";
import styles from "./decks.module.css";

/** Honest unavailable state for saved decks when the local database is not connected. */
export function PersistenceNotice({ testId = "persistence-unavailable" }: { testId?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [retried, setRetried] = useState(false);
  const wasPending = useRef(false);
  // Se o aviso continua montado quando o refresh termina, o banco segue fora.
  useEffect(() => {
    if (wasPending.current && !pending) setRetried(true);
    wasPending.current = pending;
  }, [pending]);
  return (
    <div className={styles.notice} role="status" data-testid={testId}>
      <p className={styles.noticeTitle}>{DECKS_UNAVAILABLE_MESSAGE}</p>
      <div className={styles.noticeRow}>
        <button
          type="button"
          className={styles.noticeButton}
          disabled={pending}
          aria-busy={pending}
          onClick={() => {
            setRetried(false);
            startTransition(() => router.refresh());
          }}
        >
          {pending ? "Retrying…" : "Retry"}
        </button>
        {retried && !pending && (
          <p className={styles.noticeNote} data-testid={`${testId}-still`}>
            Still unavailable
          </p>
        )}
        <p className={styles.noticeNote}>
          <span>See</span>
          <a
            href="https://github.com/MarcoMonteiro94/riftbound-trainer/blob/main/README.md"
            className={styles.noticeLink}
          >
            README
          </a>
          <span>and</span>
          <a
            href="https://github.com/MarcoMonteiro94/riftbound-trainer/blob/main/.env.example"
            className={styles.noticeLink}
          >
            .env.example
          </a>
          <span>to connect the local database.</span>
        </p>
      </div>
    </div>
  );
}
