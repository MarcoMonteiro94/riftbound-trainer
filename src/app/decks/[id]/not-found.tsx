import Link from "next/link";
import styles from "../decks.module.css";

export default function DeckNotFound() {
  return (
    <main>
      <div className={styles.empty} data-testid="deck-not-found">
        <p className={styles.emptyTitle}>Deck not found.</p>
        <p className={styles.muted}>It may have been deleted.</p>
        <Link href="/decks">Back to Decks</Link>
      </div>
    </main>
  );
}
