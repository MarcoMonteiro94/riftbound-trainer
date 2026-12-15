import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { listSavedDecks } from "@/lib/db/decks";
import { DeckLegalityError, deckListToConfig, getCardCatalog } from "@/lib/sim/cards";
import { PlayHub } from "./play-hub";
import { playStarterDecks, savedPlayDeck, type PlayDeckView } from "./play-decks";

export const metadata: Metadata = { title: "Play · Riftbound Trainer" };
export const dynamic = "force-dynamic";

/** `/play`: "Choose your mode" hub; the table itself lives at `/practice`. */
export default async function PlayPage() {
  const catalog = getCardCatalog();
  const savedDecks: PlayDeckView[] = [];
  let savedDecksUnavailable = false;
  try {
    for (const { id, name, legend, champion, list } of await listSavedDecks(getDb())) {
      try {
        const { unscriptedCount } = deckListToConfig(list, catalog);
        savedDecks.push(savedPlayDeck({ id, name, legend, champion, list, unscriptedCount }));
      } catch (error) {
        if (!(error instanceof DeckLegalityError)) throw error;
      }
    }
  } catch {
    savedDecksUnavailable = true;
  }
  return (
    <PlayHub
      decks={[...playStarterDecks(), ...savedDecks]}
      savedDecksUnavailable={savedDecksUnavailable}
    />
  );
}
