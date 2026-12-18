/**
 * #761: uma Base com 6+ unidades diferentes (e Gears), nenhuma idêntica à outra, para o ×N
 * não agrupar nada. Cartas sintéticas de custo 0, como em `base-crowd.ts`.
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

export const BASE_UNIT_NAMES = [
  "Faithful Manufactor",
  "Royal Guard",
  "Galio - Indefatigable",
  "Sand Scout",
  "Dune Walker",
  "Ember Acolyte",
  "Tide Caller",
  "Iron Sentry",
] as const;

export const BASE_UNITS_DEFS: CardDefinitionMap = withTokenDefinitions({
  ...DECK_DEFS,
  ...Object.fromEntries(
    BASE_UNIT_NAMES.map((name, index) => [
      `a-base-unit-${index}`,
      free(`a-base-unit-${index}`, "unit", { name, might: 2 + (index % 3) }),
    ]),
  ),
  "a-hand-hammer": free("a-hand-hammer", "gear", { name: "Hand Hammer" }),
  "a-hand-pennant": free("a-hand-pennant", "gear", { name: "Battle Pennant" }),
  "a-free-sand": free("a-free-sand", "spell", {
    name: "Free Sand",
    effect: { kind: "playToken", token: "Sand Soldier", count: 1, location: "base" },
  }),
});

export const BASE_UNITS_CONFIG: GameConfigInput = {
  seed: 12,
  mode: "duel",
  players: {
    p1: {
      ...DECK_A,
      mainDeck: [
        ...BASE_UNIT_NAMES.map((_, index) => `a-base-unit-${index}`),
        "a-hand-hammer",
        "a-hand-hammer",
        "a-hand-pennant",
        "a-free-sand",
      ],
    },
    p2: DECK_B,
  },
};
