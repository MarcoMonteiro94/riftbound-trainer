import { Suspense } from "react";
import { getOwnerId } from "@/lib/auth/server";
import { getDb } from "@/lib/db";
import { listSavedDecks } from "@/lib/db/decks";
import { DeckLegalityError, deckListToConfig, getCardCatalog } from "@/lib/sim/cards";
import type { SavedPracticeDeck } from "@/lib/sim/client";
import { PracticeSkeleton } from "@/components/states/Skeletons";
import { PracticeMatch } from "./practice-match";

export const dynamic = "force-dynamic";

export default function PracticePage() {
  return (
    <Suspense fallback={<PracticeSkeleton />}>
      <SavedDeckPractice />
    </Suspense>
  );
}

async function SavedDeckPractice() {
  const savedDecks: SavedPracticeDeck[] = [];
  let unavailable = false;
  try {
    const catalog = getCardCatalog();
    for (const { id, name, list } of await listSavedDecks(getDb(), await getOwnerId())) {
      try {
        const { config, defs, unscriptedCount } = deckListToConfig(list, catalog);
        savedDecks.push({ id, name, list: config, defs, unscriptedCount });
      } catch (error) {
        if (!(error instanceof DeckLegalityError)) throw error;
      }
    }
  } catch {
    unavailable = true;
  }
  return <PracticeMatch savedDecks={savedDecks} savedDecksUnavailable={unavailable} />;
}
