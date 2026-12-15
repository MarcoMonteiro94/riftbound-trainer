import type { Metadata } from "next";
import { Suspense } from "react";
import { getCardCatalog } from "@/lib/sim/cards";
import { LibrarySkeleton } from "./library-skeleton";
import { CatalogBrowser } from "./catalog-browser";
import styles from "./cards.module.css";

export const metadata: Metadata = { title: "Card library · Riftbound Trainer" };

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
