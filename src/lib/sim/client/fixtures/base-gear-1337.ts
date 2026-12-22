/**
 * #1337: Base com Gears em todos os estados para conferir que nenhum botão de
 * carta usa o fundo cinza nativo do navegador: um Equip selecionável, um Gear
 * só de leitura e um Equip exausto, ao lado de uma unidade.
 */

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

export const BASE_GEAR_1337_DEFS: CardDefinitionMap = Object.fromEntries(
  [
    free("a-legend", "legend", { domains: ["fury", "calm"] }),
    free("a-champion", "unit", { might: 1 }),
    free("a-gear-unit", "unit", { name: "Base Unit", might: 1 }),
    free("a-gear-select", "gear", {
      name: "Selectable Gear",
      tags: ["Equipment"],
      keywords: [{ id: "equip", value: { energy: 0 } }],
    }),
    free("a-gear-read", "gear", { name: "Read Only Gear" }),
    free("a-gear-exhausted", "gear", {
      name: "Exhausted Gear",
      tags: ["Equipment"],
      keywords: [{ id: "equip", value: { energy: 0 } }],
      abilities: entersExhausted,
    }),
    free("a-rune-fury", "rune", { domains: ["fury"] }),
    free("a-bf-1", "battlefield", { domains: [] }),
    free("a-bf-2", "battlefield", { domains: [] }),
    free("a-bf-3", "battlefield", { domains: [] }),
    free("b-legend", "legend", { domains: ["mind", "body"] }),
    free("b-champion", "unit", { domains: ["mind"], might: 1 }),
    free("b-unit", "unit", { domains: ["mind"], might: 1 }),
    free("b-rune-mind", "rune", { domains: ["mind"] }),
    free("b-bf-1", "battlefield", { domains: [] }),
    free("b-bf-2", "battlefield", { domains: [] }),
    free("b-bf-3", "battlefield", { domains: [] }),
  ].map((def) => [def.id, def]),
);

export const BASE_GEAR_1337_CONFIG: GameConfigInput = {
  seed: 1,
  mode: "duel",
  firstPlayer: "p1",
  players: {
    p1: {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: [
        "a-gear-unit",
        "a-gear-select",
        "a-gear-read",
        "a-gear-exhausted",
        "a-gear-unit",
        "a-gear-unit",
      ],
      runeDeck: [...Array<string>(12).fill("a-rune-fury")],
      battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
    },
    p2: {
      legend: "b-legend",
      champion: "b-champion",
      mainDeck: [...Array<string>(20).fill("b-unit")],
      runeDeck: [...Array<string>(12).fill("b-rune-mind")],
      battlefields: ["b-bf-1", "b-bf-2", "b-bf-3"],
    },
  },
};

const KEEP_BOTH_AND_START: readonly IntentInput[] = [
  { type: "mulligan", seat: "p1", cardIds: [] },
  { type: "mulligan", seat: "p2", cardIds: [] },
  { type: "startGame", seat: "p1" },
];

const BASE_P1 = { kind: "base", seat: "p1" } as const;

export const BASE_GEAR_1337_INTENTS: readonly IntentInput[] = [
  ...KEEP_BOTH_AND_START,
  { type: "playCard", seat: "p1", cardId: "c56", location: BASE_P1, payWith: [] },
  { type: "playCard", seat: "p1", cardId: "c58", location: BASE_P1, payWith: [] },
  { type: "playCard", seat: "p1", cardId: "c59", location: BASE_P1, payWith: [] },
  { type: "playCard", seat: "p1", cardId: "c66", location: BASE_P1, payWith: [] },
];
