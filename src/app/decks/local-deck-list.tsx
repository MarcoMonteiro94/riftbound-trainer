"use client";

import Link from "next/link";
import { useLocalDecks } from "./local-deck";
import styles from "./decks.module.css";

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** Locally saved drafts, shown on /decks so they can be reopened. */
export function LocalDeckList() {
  const decks = useLocalDecks();
  if (!decks || decks.length === 0) return null;
  return (
    <section aria-labelledby="local-drafts-title" data-testid="local-drafts">
      <h2 id="local-drafts-title">Local drafts</h2>
      <ul className={styles.list}>
        {decks.map((deck) => (
          <li key={deck.id}>
            <Link href={`/decks/local/${deck.id}`} className={styles.row} data-testid="local-row">
              <span className={styles.name}>{deck.name}</span>
              <span className={styles.meta}>
                {deck.list.legend} · {deck.list.champion}
              </span>
              <span className={styles.meta}>
                {deck.updatedAt > 0
                  ? `Updated ${dateFormat.format(deck.updatedAt)}`
                  : "Local draft"}
              </span>
              {deck.isLegal !== undefined && (
                <span
                  className={deck.isLegal ? styles.legal : styles.draft}
                  data-testid="local-status"
                >
                  {deck.isLegal ? "Legal" : "Draft"}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
