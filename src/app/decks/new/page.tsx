import type { Metadata } from "next";
import { getCardCatalog, toCatalogIndex } from "@/lib/sim/cards";
import { DeckEditor } from "../deck-editor";

export const metadata: Metadata = { title: "New deck · Riftbound Trainer" };

/** `/decks/new`: an empty editor; the first save creates the deck. */
export default function NewDeckPage() {
  return (
    <main>
      <DeckEditor initial={null} catalog={toCatalogIndex(getCardCatalog())} />
    </main>
  );
}
