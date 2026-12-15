import type { Metadata } from "next";
import { Suspense } from "react";
import { getCardCatalog } from "@/lib/sim/cards";
import { CatalogBrowser } from "./catalog-browser";
import styles from "./cards.module.css";

export const metadata: Metadata = { title: "Card library · Riftbound Trainer" };

/** Loading state keeps the header, toolbar and grid footprint so nothing jumps when cards arrive. */
function LibrarySkeleton() {
  return (
    <>
      <header className={styles.head}>
        <div className={styles.headText}>
          <p className={styles.overline}>Archive</p>
          <h1 className={styles.title}>Card library</h1>
          <p className={styles.sub}>
            Every card in Riftbound Trainer with real art, rules text and stats. Filter by domain,
            type, cost and set to find the piece your deck is missing.
          </p>
        </div>
        <div className={styles.countBlock} aria-hidden="true">
          <span className={`${styles.skeletonBlock} ${styles.skeletonCount}`} />
        </div>
      </header>
      <div className={styles.toolbar} aria-hidden="true">
        <span className={`${styles.skeletonBlock} ${styles.skeletonSearch}`} />
      </div>
      <p role="status" className={styles.srOnly}>
        Loading cards…
      </p>
      <ul className={styles.grid} aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <li key={i} className={styles.skeletonCard}>
            <span className={`${styles.skeletonBlock} ${styles.skeletonArt}`} />
            <span className={`${styles.skeletonBlock} ${styles.skeletonName}`} />
            <span className={`${styles.skeletonBlock} ${styles.skeletonMeta}`} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** `/cards`: browse and filter the card catalog. Filters live in the query string. */
export default function CardsPage() {
  const cards = getCardCatalog();
  return (
    <main className={styles.page}>
      <Suspense fallback={<LibrarySkeleton />}>
        <CatalogBrowser cards={cards} />
      </Suspense>
    </main>
  );
}
