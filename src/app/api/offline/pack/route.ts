import { requireApiUser } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { listSavedDecks } from "@/lib/db/decks";
import { readWithDeadline } from "@/lib/db/read";
import {
  findCatalogCard,
  findTournamentDeck,
  getCardCatalog,
  STARTER_DECKS,
  type DeckList,
} from "@/lib/sim/cards";

const addList = (names: Set<string>, list: DeckList) => {
  names.add(list.legend);
  names.add(list.champion);
  for (const entry of list.mainDeck) names.add(entry.name);
  for (const entry of list.runes) names.add(entry.name);
  for (const entry of list.sideboard ?? []) names.add(entry.name);
  for (const name of list.battlefields) names.add(name);
};

/**
 * Art URLs needed to play two decks offline (#997): the cards of both decks
 * (starters, tournament decks, saved decks or `cards=<name>` for local drafts)
 * plus every token card art, so created tokens keep their art without a connection.
 */
export async function GET(request: Request): Promise<Response> {
  const auth = await requireApiUser();
  if (auth.response !== null) return auth.response;
  const params = new URL(request.url).searchParams;
  const requested = [params.get("p1"), params.get("p2")].filter(
    (id): id is string => id !== null && id !== "",
  );
  const names = new Set<string>();
  const deckIds = new Set<string>();

  for (const id of requested) {
    deckIds.add(id);
    const starter = STARTER_DECKS.find((deck) => deck.id === id);
    if (starter) {
      addList(names, starter);
      continue;
    }
    const tournament = findTournamentDeck(id);
    if (tournament) addList(names, tournament);
  }

  const savedIds = requested.filter(
    (id) => !STARTER_DECKS.some((deck) => deck.id === id) && findTournamentDeck(id) === undefined,
  );
  if (savedIds.length > 0 && auth.user !== null) {
    try {
      const saved = await readWithDeadline(() => listSavedDecks(getDb(), auth.user!.id), {
        label: "Saved decks",
      });
      for (const deck of saved) {
        if (!savedIds.includes(deck.id)) continue;
        addList(names, deck.list);
      }
    } catch {
      // No database: the starter art is still returned.
    }
  }

  for (const name of params.getAll("cards").slice(0, 150)) {
    if (name.trim() !== "") names.add(name);
  }

  const catalog = getCardCatalog();
  const imageUrls = new Set<string>();
  for (const name of names) {
    const url = findCatalogCard(name)?.imageUrl;
    if (url) imageUrls.add(url);
  }
  for (const card of catalog) {
    if (card.supertype === "token" && card.imageUrl) imageUrls.add(card.imageUrl);
  }

  return Response.json(
    {
      deckIds: [...deckIds],
      cardNames: [...names],
      imageUrls: [...imageUrls],
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
