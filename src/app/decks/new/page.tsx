import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { getCardCatalog, toCatalogIndex } from "@/lib/sim/cards";
import { DeckEditor } from "../deck-editor";

export const metadata: Metadata = { title: "New deck · Riftbound Trainer" };

/** `/decks/new`: an empty editor; the first save creates the deck. */
export default async function NewDeckPage({
  searchParams,
}: {
  searchParams: Promise<{ add?: string }>;
}) {
  await requirePageUser("/decks/new");
  const { add } = await searchParams;
  return (
    <main>
      <DeckEditor initial={null} catalog={toCatalogIndex(getCardCatalog())} initialAdd={add} />
    </main>
  );
}
