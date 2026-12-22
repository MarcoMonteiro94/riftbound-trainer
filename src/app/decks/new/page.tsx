import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/guard";
import { getCardCatalog, parseDeckText, toCatalogIndex } from "@/lib/sim/cards";
import { DeckEditor } from "../deck-editor";

export const metadata: Metadata = { title: "New deck · Riftbound Trainer" };

/** `/decks/new`: an empty editor; the first save creates the deck. */
export default async function NewDeckPage({
  searchParams,
}: {
  searchParams: Promise<{ add?: string | string[]; list?: string | string[] }>;
}) {
  await requirePageUser("/decks/new");
  const params = await searchParams;
  const add = Array.isArray(params.add) ? params.add[0] : params.add;
  const rawList = Array.isArray(params.list) ? params.list[0] : params.list;
  const catalog = getCardCatalog();
  let prefill:
    { readonly name: string; readonly list: ReturnType<typeof parseDeckText>["list"] } | undefined;
  if (typeof rawList === "string" && rawList.trim() !== "") {
    try {
      const parsed = parseDeckText(rawList, catalog);
      const list = parsed.list;
      if (
        list.legend !== "" ||
        list.champion !== "" ||
        list.mainDeck.length > 0 ||
        list.runes.length > 0 ||
        list.battlefields.length > 0
      ) {
        prefill = { name: "", list };
      }
    } catch {
      prefill = undefined;
    }
  }
  return (
    <main>
      <DeckEditor
        initial={null}
        catalog={toCatalogIndex(catalog)}
        initialAdd={add}
        prefill={prefill}
      />
    </main>
  );
}
