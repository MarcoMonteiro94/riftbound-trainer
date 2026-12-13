import type { Metadata } from "next";
import { Suspense } from "react";
import { getCardCatalog } from "@/lib/sim/cards";
import { CatalogBrowser } from "./catalog-browser";

export const metadata: Metadata = { title: "Cards · Riftbound Trainer" };

/** `/cards`: browse and filter the card catalog. Filters live in the query string. */
export default function CardsPage() {
  const cards = getCardCatalog();
  return (
    <main>
      <h1>Cards</h1>
      <Suspense fallback={<p role="status">Loading cards…</p>}>
        <CatalogBrowser cards={cards} />
      </Suspense>
    </main>
  );
}
