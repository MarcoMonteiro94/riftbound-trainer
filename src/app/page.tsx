import Link from "next/link";
import styles from "./page.module.css";

export default function HomePage() {
  return (
    <main>
      <h1>Riftbound Trainer</h1>
      <p>Simulador e treinador do card game Riftbound.</p>
      <Link href="/practice" className={styles.cta}>
        Practice match
      </Link>
      <Link href="/cards" className={styles.secondary}>
        Cards
      </Link>
      <Link href="/decks" className={styles.secondary}>
        Decks
      </Link>
    </main>
  );
}
