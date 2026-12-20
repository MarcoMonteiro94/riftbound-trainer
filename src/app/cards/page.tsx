import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { Suspense } from "react";
import {
  CARD_PAGE_SIZE,
  catalogFacets,
  libraryCardCount,
  libraryPage,
  getCardCatalog,
  parseCatalogFilters,
  toCatalogIndex,
} from "@/lib/sim/cards";
import { getOwnerId } from "@/lib/auth/server";
import { getDb } from "@/lib/db";
import { listSavedDecks } from "@/lib/db/decks";
import { readWithDeadline } from "@/lib/db/read";
import type { EditableDeck } from "./editable-decks";
import { LibrarySkeleton } from "./library-skeleton";
import { CatalogBrowser } from "./catalog-browser";
import styles from "./cards.module.css";

export const metadata: Metadata = { title: "Card library · Riftbound Trainer" };
// The add-to-deck chooser lists the saved decks from the database.
export const dynamic = "force-dynamic";

async function loadEditableDecks(): Promise<{
  decks: EditableDeck[];
  unavailable: boolean;
}> {
  try {
    const ownerId = await getOwnerId();
    const saved = await readWithDeadline(() => listSavedDecks(getDb(), ownerId), {
      label: "Saved decks",
    });
    return {
      decks: saved.map(({ id, name, list }) => ({ id, name, list })),
      unavailable: false,
    };
  } catch {
    return { decks: [], unavailable: true };
  }
}

function toSearchParams(raw: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") params.set(key, value);
    else if (Array.isArray(value)) params.set(key, value.join(","));
  }
  return params;
}

/** `/cards`: browse and filter the card catalog. Filters live in the query string. */
export default async function CardsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePageUser("/cards");
  const params = toSearchParams(await searchParams);
  const catalog = getCardCatalog();
  const { decks, unavailable } = await loadEditableDecks();
  const filters = parseCatalogFilters(params);
  const page = libraryPage(catalog, filters, 0, CARD_PAGE_SIZE);
  return (
    <main className={styles.page}>
      <Suspense fallback={<LibrarySkeleton />}>
        <CatalogBrowser
          initialFilters={filters}
          facets={catalogFacets(catalog)}
          catalogSize={libraryCardCount(catalog)}
          initialTotal={page.total}
          initialEntries={page.entries}
          catalog={toCatalogIndex(catalog)}
          savedDecks={decks}
          savedDecksUnavailable={unavailable}
        />
      </Suspense>
    </main>
  );
}
