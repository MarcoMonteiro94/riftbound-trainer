/**
 * Os decks que o modo prática oferece para cada lado (#123): sintéticos de
 * `fixtures/decks` e decks salvos carregados pelo servidor.
 */

import type { CardDefinitionMap, GameConfigInput } from "@/lib/sim/engine";
import { DECK_A, DECK_A_F2, DECK_B, DECK_B_F2 } from "./fixtures/decks";

type DeckList = GameConfigInput["players"]["p1"];

export interface PracticeDeck {
  readonly id: string;
  /** O nome que o jogador vê no seletor. */
  readonly name: string;
  readonly list: DeckList;
}

export interface SavedPracticeDeck extends PracticeDeck {
  readonly defs: CardDefinitionMap;
  readonly unscriptedCount: number;
}

export const PRACTICE_DECKS = [
  { id: "a", name: "Fury / Calm", list: DECK_A },
  { id: "b", name: "Mind / Body", list: DECK_B },
  { id: "a-plus", name: "Fury / Calm Plus", list: DECK_A_F2 },
  { id: "b-plus", name: "Mind / Body Plus", list: DECK_B_F2 },
] as const satisfies readonly PracticeDeck[];

export type PracticeDeckId = (typeof PRACTICE_DECKS)[number]["id"];

export interface PracticeDecks {
  readonly p1: string;
  readonly p2: string;
}

/** Deck A para p1 e B para p2: a partida de sempre (`duelConfig`). */
export const DEFAULT_PRACTICE_DECKS: PracticeDecks = { p1: "a", p2: "b" };

export function isPracticeDeckId(id: string): id is PracticeDeckId {
  return PRACTICE_DECKS.some((deck) => deck.id === id);
}

export function practiceDeck(
  id: string,
  savedDecks: readonly SavedPracticeDeck[] = [],
): PracticeDeck {
  const deck =
    PRACTICE_DECKS.find((deck) => deck.id === id) ?? savedDecks.find((deck) => deck.id === id);
  if (!deck) throw new Error(`Unknown deck "${id}".`);
  return deck;
}

/** Uma config de Duel com o deck escolhido para cada lado. */
export function practiceConfig(
  seed: number,
  decks: PracticeDecks,
  savedDecks: readonly SavedPracticeDeck[] = [],
): GameConfigInput {
  return {
    seed,
    mode: "duel",
    players: {
      p1: practiceDeck(decks.p1, savedDecks).list,
      p2: practiceDeck(decks.p2, savedDecks).list,
    },
  };
}
