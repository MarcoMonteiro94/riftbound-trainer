/**
 * #755: uma Base cheia (Gears, unidades e tokens) com uma escolha de runas aberta.
 * Cartas sintéticas de custo 0 para p1 encher a Base em poucos turnos; o spell
 * "Ready two" pergunta quais runas exaustas preparar (até 2), como a Annie.
 */

import { withTokenDefinitions } from "@/lib/sim/cards";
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

export const BASE_CROWD_DEFS: CardDefinitionMap = withTokenDefinitions({
  ...DECK_DEFS,
  "a-free-gear-1": free("a-free-gear-1", "gear", { name: "Free Gear One" }),
  "a-free-gear-2": free("a-free-gear-2", "gear", { name: "Free Gear Two" }),
  "a-free-unit": free("a-free-unit", "unit", { name: "Free Unit", might: 2 }),
  "a-free-recruits": free("a-free-recruits", "spell", {
    name: "Free Recruits",

    effect: { kind: "playToken", token: "Recruit", count: 3, location: "base" },
  }),
  "a-ready-two": free("a-ready-two", "spell", {
    name: "Ready Two",

    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "rune", controller: "friendly", exhausted: true },
          count: { upTo: 2 },
          bind: "runes",
        },
        { kind: "ready", target: { bound: "runes" } },
      ],
    },
  }),
});

export const BASE_CROWD_CONFIG: GameConfigInput = {
  seed: 755,
  mode: "duel",
  players: {
    p1: {
      ...DECK_A,
      mainDeck: [
        ...Array<string>(5).fill("a-free-gear-1"),
        ...Array<string>(3).fill("a-free-gear-2"),
        ...Array<string>(4).fill("a-free-unit"),
        ...Array<string>(6).fill("a-free-recruits"),
        ...Array<string>(2).fill("a-ready-two"),
      ],
    },
    p2: DECK_B,
  },
};
