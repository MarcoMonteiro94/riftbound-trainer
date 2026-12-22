/**
 * O conjunto de decks que `/decks` e `/play` listam: starters + decks salvos
 * (inclusive Draft). Sem banco, só os starters e `unavailable: true`.
 */
import type { DeckOwnerId } from "@/lib/db/decks";
import { getDb } from "@/lib/db";
import { listSavedDecks } from "@/lib/db/decks";
import { readWithDeadline } from "@/lib/db/read";
import {
  playStarterDecks,
  playTournamentDecks,
  savedDeckViews,
  type PlayDeckView,
} from "./play-decks";

export interface DeckCatalog {
  readonly decks: readonly PlayDeckView[];
  /** The database could not be read: saved decks are missing from `decks`. */
  readonly unavailable: boolean;
}

export async function loadDeckCatalog(ownerId: DeckOwnerId = null): Promise<DeckCatalog> {
  const builtIn = [...playStarterDecks(), ...playTournamentDecks()];
  try {
    const saved = await readWithDeadline(() => listSavedDecks(getDb(), ownerId), {
      label: "Deck catalog",
    });
    return { decks: [...builtIn, ...savedDeckViews(saved)], unavailable: false };
  } catch {
    return { decks: builtIn, unavailable: true };
  }
}
