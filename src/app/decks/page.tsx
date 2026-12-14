import type { Metadata } from "next";
import Link from "next/link";
import type { DeckSummary } from "@/lib/db/decks";
import { listDecksAction } from "./actions";
import styles from "./decks.module.css";

export const metadata: Metadata = { title: "Decks · Riftbound Trainer" };
// The list reads the database on every request.
export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** `/decks`: the saved decks, newest first, each marked Legal or Draft. */
export default async function DecksPage() {
  let decks: DeckSummary[] | null = null;
  try {
    decks = await listDecksAction();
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
        <div className={styles.empty} role="alert" data-testid="decks-error">
          <p className={styles.emptyTitle}>Couldn&apos;t load your decks.</p>
          <p className={styles.muted}>Reload the page to try again.</p>
        </div>
      ) : decks.length === 0 ? (
        <div className={styles.empty} data-testid="decks-empty">
          <p className={styles.emptyTitle}>No decks yet.</p>
          <p className={styles.muted}>Pick a Legend and a Chosen Champion to build your first.</p>
        </div>
      ) : (
        <ul className={styles.list} data-testid="deck-list">
          {decks.map((deck) => (
            <li key={deck.id}>
              <Link href={`/decks/${deck.id}`} className={styles.row} data-testid="deck-row">
                <span className={styles.name}>{deck.name}</span>
                <span className={styles.meta}>
                  {deck.legend} · {deck.champion}
                </span>
                <span className={styles.meta}>Updated {dateFormat.format(deck.updatedAt)}</span>
                <span
                  className={deck.isLegal ? styles.legal : styles.draft}
                  data-testid="deck-status"
                >
                  {deck.isLegal ? "Legal" : "Draft"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
