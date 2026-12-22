/**
 * #1244: Base com 3 cartas, 1 unidade pronta e 2 exaustas, para travar o centro/alvo da
 * unidade pronta contra a arte rotacionada da vizinha em todos os viewports. As cartas
 * sintéticas custam 0 e as exaustas entram exaustas por replacement (como Scryer's Bloom).
 */

import type { CardDefinition, CardDefinitionMap, GameConfigInput } from "@/lib/sim/engine";
import { DECK_A, DECK_B, DECK_DEFS } from "./decks";

const free = (
  id: string,
  type: CardDefinition["type"],
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type,
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  ...extra,
});

const entersExhausted: NonNullable<CardDefinition["abilities"]> = [
  {
    id: "enterExhausted",
    kind: "replacement",
    event: "enterBoard",
    filter: { self: true },
    mode: "as",
    replaceWith: [{ kind: "modifyEntry", exhausted: true }],
  },
];

const entersReady: NonNullable<CardDefinition["abilities"]> = [
  {
    id: "enterReady",
    kind: "replacement",
    event: "enterBoard",
    filter: { self: true },
    mode: "as",
    replaceWith: [{ kind: "modifyEntry", exhausted: false }],
  },
];

export const BASE_FAN_DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  "a-fan-ready": free("a-fan-ready", "unit", {
    name: "Traveling Merchant",
    might: 2,
    abilities: entersReady,
  }),
  "a-fan-poro": free("a-fan-poro", "unit", {
    name: "Mystic Poro",
    might: 2,
    abilities: entersExhausted,
  }),
  "a-fan-manufactor": free("a-fan-manufactor", "unit", {
    name: "Faithful Manufactor",
    might: 2,
    abilities: entersExhausted,
  }),
};

export const BASE_FAN_CONFIG: GameConfigInput = {
  seed: 1244,
  mode: "duel",
  players: {
    p1: {
      ...DECK_A,
      mainDeck: [
        "a-fan-ready",
        "a-fan-poro",
        "a-fan-manufactor",
        "a-fan-ready",
        "a-fan-poro",
        "a-fan-manufactor",
      ],
    },
    p2: DECK_B,
  },
};
