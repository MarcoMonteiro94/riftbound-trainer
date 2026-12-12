/**
 * Named scenarios: a config plus an intent prefix over the synthetic test
 * decks, so tests and E2E runs (`?scenario=<id>`) start from a known state.
 * The prefix is the controller's baseline: undo stops there.
 */

import type { CardDefinitionMap, GameConfigInput, IntentInput, Seat } from "@/lib/sim/engine";
import { DECK_DEFS, duelConfig } from "./fixtures/decks";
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

export const SCENARIO_IDS = ["opening", "main-phase", "opponent-turn"] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export const SCENARIOS: Readonly<Record<ScenarioId, Scenario>> = {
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
};

export function isScenarioId(value: unknown): value is ScenarioId {
  return typeof value === "string" && (SCENARIO_IDS as readonly string[]).includes(value);
}

export function createScenarioController(id: ScenarioId): MatchController {
  const { config, defs, viewer, intents } = SCENARIOS[id];
  return createMatchController({ config, defs, viewer, initialIntents: intents });
}
