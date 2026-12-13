import type { Metadata } from "next";
import { getCardCatalog } from "@/lib/sim/cards";
import { ImportDeck } from "../import-deck";

export const metadata: Metadata = { title: "Import list · Riftbound Trainer" };

/** `/decks/import`: paste a deck list, preview it, save it as a deck. */
export default function ImportDeckPage() {
  return (
    <main>
      <ImportDeck catalog={getCardCatalog()} />
    </main>
  );
}
