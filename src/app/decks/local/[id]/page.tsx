import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { getCardCatalog, toCatalogIndex } from "@/lib/sim/cards";
import { LocalDeckLoader } from "../../local-deck-loader";

export const metadata: Metadata = { title: "Deck · Riftbound Trainer" };

/** `/decks/local/[id]`: a local draft stored in this browser. */
export default async function LocalDeckPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; add?: string }>;
}) {
  await requirePageUser("/decks");
  const { id } = await params;
  const { saved, add } = await searchParams;
  return (
    <main>
      <LocalDeckLoader
        id={id}
        catalog={toCatalogIndex(getCardCatalog())}
        justCreated={saved === "1"}
        initialAdd={add}
      />
    </main>
  );
}
