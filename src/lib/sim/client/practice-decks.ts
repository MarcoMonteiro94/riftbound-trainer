/**
 * Os decks que o modo prática oferece para cada lado (#123, #124): os starters
 * reais da F4 (#106) e os decks salvos carregados pelo servidor. Os decks
 * sintéticos ficam só nos cenários de teste (`scenarios.ts`).
 */

import { DEFAULT_RULES } from "@/lib/sim/engine";
import type { CardDefinitionMap, EngineRules, GameConfigInput, Seat } from "@/lib/sim/engine";
import type { CardArtMap } from "@/lib/sim/cards/printing-art";
import {
  STARTER_DECKS,
  TOURNAMENT_DECKS,
  findTournamentDeck,
  starterDeckConfig,
  starterDefinitions,
  starterMatchSetup,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
} from "@/lib/sim/cards";

type DeckList = GameConfigInput["players"]["p1"];

const STARTER_DECK_IDS = ["annie", "garen"] as const;

export interface PracticeDeck {
  readonly id: string;
  /** O nome que o jogador vê no seletor. */
  readonly name: string;
  readonly list: DeckList;
}

export interface SavedPracticeDeck extends PracticeDeck {
  readonly defs: CardDefinitionMap;
  readonly unscriptedCount: number;
  /** Alt art do deck (#1019): nome → riftbound_id validado. */
  readonly cardArts?: CardArtMap;
}

function starterDeck(id: (typeof STARTER_DECK_IDS)[number]) {
  const deck = STARTER_DECKS.find((candidate) => candidate.id === id);
  if (!deck) throw new Error(`Missing starter deck "${id}".`);
  return { id: deck.id, name: deck.name, list: starterDeckConfig(deck) };
}

export const PRACTICE_DECKS = STARTER_DECK_IDS.map(starterDeck) as readonly PracticeDeck[];

/** Os decks de torneio do catálogo (#1231), jogáveis na prática e como adversário. */
export const TOURNAMENT_PRACTICE_DECKS: readonly PracticeDeck[] = TOURNAMENT_DECKS.map((deck) => ({
  id: deck.id,
  name: deck.name,
  list: tournamentDeckConfig(deck),
}));

/** Todos os decks embutidos (starters + torneio), na ordem dos seletores. */
export const BUILT_IN_PRACTICE_DECKS: readonly PracticeDeck[] = [
  ...PRACTICE_DECKS,
  ...TOURNAMENT_PRACTICE_DECKS,
];

export type PracticeDeckId = (typeof STARTER_DECK_IDS)[number];

export interface PracticeDecks {
  readonly p1: string;
  readonly p2: string;
}

/** Annie para p1 e Garen para p2: os starters da prática. */
export const DEFAULT_PRACTICE_DECKS: PracticeDecks = { p1: "annie", p2: "garen" };

export function isPracticeDeckId(id: string): boolean {
  return BUILT_IN_PRACTICE_DECKS.some((deck) => deck.id === id);
}

export function practiceDeck(
  id: string,
  savedDecks: readonly SavedPracticeDeck[] = [],
): PracticeDeck {
  const deck =
    BUILT_IN_PRACTICE_DECKS.find((deck) => deck.id === id) ??
    savedDecks.find((deck) => deck.id === id);
  if (!deck) throw new Error(`Unknown deck "${id}".`);
  return deck;
}

/** Uma config de Duel com o deck escolhido para cada lado. */
export function practiceConfig(
  seed: number,
  decks: PracticeDecks,
  savedDecks: readonly SavedPracticeDeck[] = [],
  firstPlayer?: Seat,
): GameConfigInput {
  return {
    seed,
    mode: "duel",
    players: {
      p1: practiceDeck(decks.p1, savedDecks).list,
      p2: practiceDeck(decks.p2, savedDecks).list,
    },
    ...(firstPlayer ? { firstPlayer } : {}),
  };
}

export interface PracticeMatchSetup {
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules;
}

/**
 * O setup de uma partida de prática: Annie × Garen usa `starterMatchSetup`
 * (#106) sem cópia; qualquer outra combinação junta as definições dos
 * starters com as dos decks salvos escolhidos.
 */
export function practiceMatchSetup(
  seed: number,
  decks: PracticeDecks,
  savedDecks: readonly SavedPracticeDeck[] = [],
  firstPlayer?: Seat,
): PracticeMatchSetup {
  if (
    firstPlayer === undefined &&
    decks.p1 === DEFAULT_PRACTICE_DECKS.p1 &&
    decks.p2 === DEFAULT_PRACTICE_DECKS.p2 &&
    !savedDecks.some(({ id }) => id === decks.p1 || id === decks.p2)
  ) {
    return starterMatchSetup(seed);
  }
  const defs: Record<string, CardDefinitionMap[string]> = { ...starterDefinitions() };
  for (const seat of ["p1", "p2"] as const) {
    const tournament = findTournamentDeck(decks[seat]);
    if (tournament) Object.assign(defs, tournamentDeckDefinitions(tournament));
    const saved = savedDecks.find(({ id }) => id === decks[seat]);
    if (saved) Object.assign(defs, saved.defs);
  }
  return {
    config: practiceConfig(seed, decks, savedDecks, firstPlayer),
    defs,
    rules: DEFAULT_RULES,
  };
}
