import type { Metadata } from "next";
import Link from "next/link";
import type { DeckListItem } from "./deck-handlers";
import { listDecksAction } from "./actions";
import { LocalDeckList } from "./local-deck-list";
import { PersistenceNotice } from "./persistence-notice";
import styles from "./decks.module.css";
import { SUPPORT_DECK_MISSING, SUPPORT_READY } from "@/components/cards/support-labels";

export const metadata: Metadata = { title: "Decks · Riftbound Trainer" };
// The list reads the database on every request.
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** `/decks`: the saved decks, newest first, each marked Legal or Draft. */
export default async function DecksPage() {
  let decks: DeckListItem[] | null = null;
  try {
    const result = await listDecksAction();
    decks = result.ok ? result.value : null;
  } catch {
    decks = null;
  }
  return (
    <main>
      <div className={styles.head}>
        <h1>Decks</h1>
        <div className={styles.actions}>
          <Link href="/decks/import" className={styles.secondary}>
            Import list
          </Link>
          <Link href="/decks/new" className={styles.primary}>
            New deck
          </Link>
        </div>
      </div>
      {decks === null ? (
        <PersistenceNotice testId="decks-unavailable" />
      ) : decks.length === 0 ? (
        <div className={styles.empty} data-testid="decks-empty">
          <p className={styles.emptyTitle}>No decks yet.</p>
          <p className={styles.muted}>Pick a Legend and a Chosen Champion to build your first.</p>
        </div>
      ) : (
        <ul className={styles.list} data-testid="deck-list">
          {decks.map((deck) => (
            <li key={deck.id} className={styles.rowWrap}>
              <Link href={`/decks/${deck.id}`} className={styles.row} data-testid="deck-row">
                <span className={styles.name}>{deck.name}</span>
                <span className={styles.meta}>
                  {deck.legend} · {deck.champion}
                </span>
                <span className={styles.meta}>Updated {dateFormat.format(deck.updatedAt)}</span>
                <span className={styles.badges}>
                  <span
                    className={deck.isLegal ? styles.legal : styles.draft}
                    data-testid="deck-status"
                  >
                    {deck.isLegal ? "Legal" : "Draft"}
                  </span>
                  <span
                    className={deck.unsupportedCount > 0 ? styles.unsupported : styles.supported}
                    data-testid="deck-support"
                  >
                    {deck.unsupportedCount > 0 ? SUPPORT_DECK_MISSING : SUPPORT_READY}
                  </span>
                </span>
              </Link>
              {deck.isLegal && (
                <Link
                  href={`/practice?p1=${encodeURIComponent(deck.id)}`}
                  className={styles.play}
                  aria-label={`Play ${deck.name}`}
                  data-testid="deck-play"
                >
                  Play
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      <LocalDeckList />
    </main>
  );
}
