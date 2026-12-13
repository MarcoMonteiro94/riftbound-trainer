/**
 * Os decks que o modo prática oferece para cada lado (#123). Por enquanto só
 * os sintéticos de `fixtures/decks`; os starters entram na #124. Todos usam
 * `DECK_DEFS`, então qualquer combinação roda com as mesmas definições.
 */

import type { GameConfigInput } from "@/lib/sim/engine";
import { DECK_A, DECK_A_F2, DECK_B, DECK_B_F2 } from "./fixtures/decks";

type DeckList = GameConfigInput["players"]["p1"];

export interface PracticeDeck {
  readonly id: string;
  /** O nome que o jogador vê no seletor. */
  readonly name: string;
  readonly list: DeckList;
}

export const PRACTICE_DECKS = [
  { id: "a", name: "Fury / Calm", list: DECK_A },
  { id: "b", name: "Mind / Body", list: DECK_B },
  { id: "a-plus", name: "Fury / Calm Plus", list: DECK_A_F2 },
  { id: "b-plus", name: "Mind / Body Plus", list: DECK_B_F2 },
] as const satisfies readonly PracticeDeck[];

export type PracticeDeckId = (typeof PRACTICE_DECKS)[number]["id"];

export interface PracticeDecks {
  readonly p1: PracticeDeckId;
  readonly p2: PracticeDeckId;
}

/** Deck A para p1 e B para p2: a partida de sempre (`duelConfig`). */
export const DEFAULT_PRACTICE_DECKS: PracticeDecks = { p1: "a", p2: "b" };

export function isPracticeDeckId(id: string): id is PracticeDeckId {
  return PRACTICE_DECKS.some((deck) => deck.id === id);
}

export function practiceDeck(id: PracticeDeckId): PracticeDeck {
  return PRACTICE_DECKS.find((deck) => deck.id === id)!;
}

/** Uma config de Duel com o deck escolhido para cada lado. */
export function practiceConfig(seed: number, decks: PracticeDecks): GameConfigInput {
  return {
    seed,
    mode: "duel",
    players: { p1: practiceDeck(decks.p1).list, p2: practiceDeck(decks.p2).list },
  };
}
