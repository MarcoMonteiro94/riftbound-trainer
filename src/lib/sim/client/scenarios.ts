/**
 * Named scenarios: a config plus an intent prefix over the synthetic test
 * decks, so tests and E2E runs (`?scenario=<id>`) start from a known state.
 * The prefix is the controller's baseline: undo stops there.
 */

import type { CardDefinitionMap, GameConfigInput, IntentInput, Seat } from "@/lib/sim/engine";
import { DECK_A, DECK_B, DECK_DEFS, duelConfig } from "./fixtures/decks";
import { createMatchController, type MatchController } from "./match-controller";

export interface Scenario {
  readonly description: string;
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly viewer: Seat;
  readonly intents: readonly IntentInput[];
}

/** Seed 7: p1 is the First Player. */
const SEED = 7;

const KEEP_BOTH_AND_START: readonly IntentInput[] = [
  { type: "mulligan", seat: "p1", cardIds: [] },
  { type: "mulligan", seat: "p2", cardIds: [] },
  { type: "startGame", seat: "p1" },
];

/** Deck A for p2 with the 1-cost units swapped for the 5-cost one, so the opening hand holds both. */
const MAIN_THREE_RUNES: GameConfigInput = {
  ...duelConfig(SEED),
  players: {
    p1: DECK_B,
    p2: { ...DECK_A, mainDeck: DECK_A.mainDeck.map((id) => (id === "a-unit-1" ? "a-unit-6" : id)) },
  },
};

export const SCENARIO_IDS = [
  "opening",
  "main-phase",
  "opponent-turn",
  "spell-on-chain",
  "showdown",
  "main-three-runes",
] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export const SCENARIOS: Readonly<Record<ScenarioId, Scenario>> = {
  "spell-on-chain": {
    description: "A spell awaits both players passing Priority.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      {
        type: "playCard",
        seat: "p1",
        cardId: "c73",
        payWith: [{ runeId: "c78", ability: "exhaust" }],
      },
    ],
  },
  showdown: {
    description: "A unit moves to a Battlefield and starts a Showdown.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [
      ...KEEP_BOTH_AND_START,
      {
        type: "playCard",
        seat: "p1",
        cardId: "c70",
        location: { kind: "base", seat: "p1" },
        payWith: [
          { runeId: "c78", ability: "exhaust" },
          { runeId: "c79", ability: "exhaust" },
          // Sobra (a-unit-2 custa 2), mas os ids abaixo (c84, c28) dependem dela.
          { runeId: "c78", ability: "recycle" },
        ],
      },
      { type: "endTurn", seat: "p1" },
      { type: "endTurn", seat: "p2" },
      {
        type: "standardMove",
        seat: "p1",
        unitIds: ["c84"],
        destination: { kind: "battlefield", id: "c28" },
      },
    ],
  },
  opening: {
    description: "A fresh Duel: both players still have to mulligan.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [],
  },
  "main-phase": {
    description: "Both players kept; p1 is in their Main Phase of turn 1.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: KEEP_BOTH_AND_START,
  },
  "opponent-turn": {
    description: "p1 ended turn 1 without playing; p2 is in their Main Phase of turn 2.",
    config: duelConfig(SEED),
    defs: DECK_DEFS,
    viewer: "p1",
    intents: [...KEEP_BOTH_AND_START, { type: "endTurn", seat: "p1" }],
  },
  "main-three-runes": {
    description: "Your Main Phase of turn 2: 3 ready runes, units costing 2 and 5 in hand.",
    config: MAIN_THREE_RUNES,
    defs: DECK_DEFS,
    viewer: "p2",
    intents: [...KEEP_BOTH_AND_START, { type: "endTurn", seat: "p1" }],
  },
};

export function isScenarioId(value: unknown): value is ScenarioId {
  return typeof value === "string" && (SCENARIO_IDS as readonly string[]).includes(value);
}

export function createScenarioController(id: ScenarioId): MatchController {
  const { config, defs, viewer, intents } = SCENARIOS[id];
  return createMatchController({ config, defs, viewer, initialIntents: intents });
}
