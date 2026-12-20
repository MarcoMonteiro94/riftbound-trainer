import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { getCardCatalog } from "@/lib/sim/cards";
import { ImportDeck } from "../import-deck";

export const metadata: Metadata = { title: "Import list · Riftbound Trainer" };

/** `/decks/import`: paste a deck list, preview it, save it as a deck. */
export default async function ImportDeckPage() {
  await requirePageUser("/decks/import");
  return (
    <main>
      <ImportDeck catalog={getCardCatalog()} />
    </main>
  );
}
