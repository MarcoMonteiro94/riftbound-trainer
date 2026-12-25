import { Suspense } from "react";
import { requirePageUser } from "@/lib/auth/guard";
import { getOwnerId } from "@/lib/auth/server";
import { getViewer } from "@/lib/auth/profile";
import { DEFAULT_SEAT_COSMETICS, normalizeSeatCosmetics } from "@/lib/cosmetics";
import { getDb } from "@/lib/db";
import { listSavedDecks } from "@/lib/db/decks";
import { readWithDeadline } from "@/lib/db/read";
import {
  DeckLegalityError,
  deckListToConfig,
  getCardCatalog,
  resolveCardArtMap,
} from "@/lib/sim/cards";
import type { SavedPracticeDeck } from "@/lib/sim/client";
import { PracticeSkeleton } from "@/components/states/Skeletons";
import { PracticeMatch } from "./practice-match";

export const dynamic = "force-dynamic";

export default async function PracticePage() {
  await requirePageUser("/practice");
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
    const ownerId = await getOwnerId();
    const saved = await readWithDeadline(() => listSavedDecks(getDb(), ownerId), {
      label: "Saved decks",
    });
    for (const { id, name, list, cardArts } of saved) {
      try {
        const { config, defs, unscriptedCount } = deckListToConfig(list, catalog);
        const resolvedArts =
          cardArts === undefined ? undefined : resolveCardArtMap(cardArts, catalog);
        savedDecks.push({
          id,
          name,
          list: config,
          source: list,
          defs,
          unscriptedCount,
          ...(resolvedArts === undefined || Object.keys(resolvedArts).length === 0
            ? {}
            : { cardArts: resolvedArts }),
        });
      } catch (error) {
        if (!(error instanceof DeckLegalityError)) throw error;
      }
    }
  } catch {
    unavailable = true;
  }
  let viewerCosmetics = DEFAULT_SEAT_COSMETICS;
  try {
    const viewer = await getViewer();
    if (viewer?.premium && viewer.profile) {
      viewerCosmetics = normalizeSeatCosmetics({
        playmat: viewer.profile.playmatId,
        cardback: viewer.profile.cardbackId,
      });
    }
  } catch {
    viewerCosmetics = DEFAULT_SEAT_COSMETICS;
  }
  return (
    <PracticeMatch
      savedDecks={savedDecks}
      savedDecksUnavailable={unavailable}
      viewerCosmetics={viewerCosmetics}
    />
  );
}
