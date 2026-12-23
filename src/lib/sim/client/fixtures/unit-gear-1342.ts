/**
 * #1342: p1's Base has Apprentice Smith with six real Equipment attached, and
 * Turn to Dust in the chain asks which Equipment to give [Temporary] to. The
 * list of Equipment has to open already with the targets marked.
 */

import { findCatalogCard, toCardDefinition } from "@/lib/sim/cards";
import type {
  CardDefinition,
  CardDefinitionMap,
  GameConfigInput,
  IntentInput,
} from "@/lib/sim/engine";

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

const GEAR = [
  "Hand Hammer",
  "Brutalizer",
  "B.F. Sword",
  "Sacred Shears",
  "Doran's Shield",
  "Soul Sword",
] as const;

const TURN_TO_DUST: CardDefinition = {
  ...toCardDefinition(findCatalogCard("Turn to Dust")!),
  id: "a-spell",
  energyCost: 0,
  powerCost: [],
};

export const UNIT_GEAR_1342_DEFS: CardDefinitionMap = {
  "a-legend": free("a-legend", "legend", { domains: ["fury", "calm"] }),
  "a-champion": free("a-champion", "unit", { might: 1 }),
  "a-unit": free("a-unit", "unit", {
    name: "Apprentice Smith",
    might: 2,
    domains: ["calm"],
  }),
  ...Object.fromEntries(
    GEAR.map((name, index) => [
      `a-gear-${index}`,
      free(`a-gear-${index}`, "gear", {
        name,
        tags: ["Equipment"],
        keywords: [{ id: "equip", value: { energy: 0 } }],
      }),
    ]),
  ),
  "a-spell": TURN_TO_DUST,
  "a-rune-fury": free("a-rune-fury", "rune", { domains: ["fury"] }),
  "a-bf-1": free("a-bf-1", "battlefield", { domains: [] }),
  "a-bf-2": free("a-bf-2", "battlefield", { domains: [] }),
  "a-bf-3": free("a-bf-3", "battlefield", { domains: [] }),
  "b-legend": free("b-legend", "legend", { domains: ["mind", "body"] }),
  "b-champion": free("b-champion", "unit", { might: 1, domains: ["mind"] }),
  "b-unit": free("b-unit", "unit", { might: 1, domains: ["mind"] }),
  "b-rune-mind": free("b-rune-mind", "rune", { domains: ["mind"] }),
  "b-bf-1": free("b-bf-1", "battlefield", { domains: [] }),
  "b-bf-2": free("b-bf-2", "battlefield", { domains: [] }),
  "b-bf-3": free("b-bf-3", "battlefield", { domains: [] }),
};

export const UNIT_GEAR_1342_CONFIG: GameConfigInput = {
  seed: 1,
  mode: "duel",
  firstPlayer: "p1",
  players: {
    p1: {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: [
        "a-unit",
        ...GEAR.map((_, index) => `a-gear-${index}`),
        "a-spell",
        "a-spell",
        "a-spell",
        "a-spell",
        "a-spell",
      ],
      runeDeck: Array<string>(12).fill("a-rune-fury"),
      battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
    },
    p2: {
      legend: "b-legend",
      champion: "b-champion",
      mainDeck: Array<string>(12).fill("b-unit"),
      runeDeck: Array<string>(12).fill("b-rune-mind"),
      battlefields: ["b-bf-1", "b-bf-2", "b-bf-3"],
    },
  },
};

export const UNIT_GEAR_1342_INTENTS: readonly IntentInput[] = [
  { type: "mulligan", seat: "p1", cardIds: [] },
  { type: "mulligan", seat: "p2", cardIds: [] },
  { type: "startGame", seat: "p1" },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  { type: "playCard", seat: "p1", cardId: "c83", location: { kind: "base", seat: "p1" } },
  { type: "playCard", seat: "p1", cardId: "c55" },
  { type: "playCard", seat: "p1", cardId: "c56" },
  { type: "playCard", seat: "p1", cardId: "c57" },
  { type: "playCard", seat: "p1", cardId: "c64" },
  { type: "playCard", seat: "p1", cardId: "c71" },
  { type: "activateAbility", seat: "p1", sourceId: "c89", abilityId: "kw:equip:0" },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  { type: "activateAbility", seat: "p1", sourceId: "c92", abilityId: "kw:equip:0" },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  { type: "activateAbility", seat: "p1", sourceId: "c95", abilityId: "kw:equip:0" },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  { type: "activateAbility", seat: "p1", sourceId: "c98", abilityId: "kw:equip:0" },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  { type: "activateAbility", seat: "p1", sourceId: "c101", abilityId: "kw:equip:0" },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  { type: "endTurn", seat: "p1" },
  { type: "endTurn", seat: "p2" },
  { type: "playCard", seat: "p1", cardId: "c118" },
  { type: "activateAbility", seat: "p1", sourceId: "c121", abilityId: "kw:equip:0" },
  { type: "passPriority", seat: "p1" },
  { type: "passPriority", seat: "p2" },
  { type: "playCard", seat: "p1", cardId: "c54" },
];
