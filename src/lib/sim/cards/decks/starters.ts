/**
 * The two starter decks of Phase 4: Annie (Fury/Chaos) and Garen (Body/Order)
 * from Origins: Proving Grounds (set OGS), by canonical catalog name.
 *
 * Source: the decklists printed in the Proving Grounds rules insert (UVS,
 * "OGS-ProvingGrounds-HowtoPlay-EN.pdf", pp. 20–21). The insert is a 1v1
 * format with one battlefield and a 40-card deck that includes the Chosen
 * Champion; the engine keeps the champion out of `mainDeck` and needs 3
 * battlefields (487.4), so each list differs from the printed one in exactly:
 * - one copy of the recommended champion is the Chosen Champion, and one copy
 *   of a two-copy card already in the list is added to keep 40 cards
 *   (Annie: Pouty Poro 2 → 3; Garen: Petty Officer 2 → 3);
 * - two Origins battlefields join the printed one.
 * `docs/starter-decks.md` has the lists and the card × mechanic × issue matrix.
 */

import type {
  CardDefinition,
  CardDefinitionMap,
  DeckConfig,
  GameConfigInput,
} from "@/lib/sim/engine";
import { CardCatalogError, cardIdOf, toCardDefinition } from "../to-card-definition";
import { findCatalogCard } from "../catalog";

export interface StarterDeckEntry {
  readonly name: string;
  readonly count: number;
}

export interface StarterDeck {
  readonly id: string;
  readonly name: string;
  /** The Champion Legend (103.2). */
  readonly legend: string;
  /** The Chosen Champion (103.3.b), not counted in `mainDeck`. */
  readonly champion: string;
  readonly mainDeck: readonly StarterDeckEntry[];
  readonly runes: readonly StarterDeckEntry[];
  readonly battlefields: readonly string[];
}

export const STARTER_DECKS: readonly StarterDeck[] = [
  {
    id: "annie",
    name: "Annie – Dark Child",
    legend: "Annie - Dark Child",
    champion: "Annie - Fiery",
    mainDeck: [
      { name: "Annie - Fiery", count: 1 },
      { name: "Annie - Stubborn", count: 2 },
      { name: "Pouty Poro", count: 3 },
      { name: "Mystic Poro", count: 3 },
      { name: "Traveling Merchant", count: 3 },
      { name: "Sneaky Deckhand", count: 3 },
      { name: "Maddened Marauder", count: 3 },
      { name: "Sai Scout", count: 3 },
      { name: "Tibbers", count: 2 },
      { name: "Gust", count: 3 },
      { name: "Incinerate", count: 3 },
      { name: "Flash", count: 2 },
      { name: "Morbid Return", count: 3 },
      { name: "Disintegrate", count: 3 },
      { name: "Firestorm", count: 3 },
    ],
    runes: [
      { name: "Fury Rune", count: 6 },
      { name: "Chaos Rune", count: 6 },
    ],
    battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
  },
  {
    id: "garen",
    name: "Garen – Might of Demacia",
    legend: "Garen - Might of Demacia",
    champion: "Garen - Commander",
    mainDeck: [
      { name: "Garen - Rugged", count: 2 },
      { name: "Garen - Commander", count: 1 },
      { name: "Daring Poro", count: 3 },
      { name: "Crackshot Corsair", count: 3 },
      { name: "First Mate", count: 3 },
      { name: "Faithful Manufactor", count: 3 },
      { name: "Noxian Drummer", count: 3 },
      { name: "Vanguard Sergeant", count: 3 },
      { name: "Dune Drake", count: 2 },
      { name: "Petty Officer", count: 3 },
      { name: "Vanguard Attendant", count: 3 },
      { name: "Confront", count: 3 },
      { name: "Back to Back", count: 3 },
      { name: "Decisive Strike", count: 2 },
      { name: "Recruit the Vanguard", count: 3 },
    ],
    runes: [
      { name: "Body Rune", count: 6 },
      { name: "Order Rune", count: 6 },
    ],
    battlefields: ["Trifarian War Camp", "Altar to Unity", "Navori Fighting Pit"],
  },
];

const expand = (entries: readonly StarterDeckEntry[]): string[] =>
  entries.flatMap(({ name, count }) => Array.from({ length: count }, () => cardIdOf(name)));

/** The engine's `DeckConfig` for a starter (definition ids, one per copy). */
export function starterDeckConfig(deck: StarterDeck): DeckConfig {
  return {
    legend: cardIdOf(deck.legend),
    champion: cardIdOf(deck.champion),
    mainDeck: expand(deck.mainDeck),
    runeDeck: expand(deck.runes),
    battlefields: deck.battlefields.map(cardIdOf),
  };
}

function starter(id: string): StarterDeck {
  const deck = STARTER_DECKS.find((candidate) => candidate.id === id);
  if (deck === undefined) throw new CardCatalogError(`no starter deck "${id}"`);
  return deck;
}

/** A Duel config with Annie as p1 and Garen as p2 (pair it with `starterDefinitionMap`). */
export function starterConfig(seed: number): GameConfigInput {
  return {
    seed,
    mode: "duel",
    players: { p1: starterDeckConfig(starter("annie")), p2: starterDeckConfig(starter("garen")) },
  };
}

/** The `CardDefinition` of every distinct card of both starters, by id. */
export function starterDefinitionMap(): CardDefinitionMap {
  const defs: Record<string, CardDefinition> = {};
  for (const deck of STARTER_DECKS) {
    const names = [
      deck.legend,
      deck.champion,
      ...deck.mainDeck.map((entry) => entry.name),
      ...deck.runes.map((entry) => entry.name),
      ...deck.battlefields,
    ];
    for (const name of names) {
      const card = findCatalogCard(name);
      if (card === undefined) throw new CardCatalogError(`"${name}" is not in the catalog`);
      defs[cardIdOf(name)] ??= toCardDefinition(card);
    }
  }
  return defs;
}
