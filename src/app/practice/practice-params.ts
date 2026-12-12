/**
 * What `/practice` plays, read from its query string: `?seed=<n>` starts a
 * fresh match over the synthetic decks, `?scenario=<id>` loads a named
 * scenario (it carries its own seed, so it wins over `?seed=`). Both are
 * deterministic, so E2E runs and shared links reproduce the same table.
 */

import {
  createMatchController,
  createScenarioController,
  isScenarioId,
  SCENARIO_IDS,
  type MatchController,
  type ScenarioId,
} from "@/lib/sim/client";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";

/** The engine reads the seed as an unsigned 32-bit integer (`seedRng`). */
export const MAX_SEED = 0xffff_ffff;

export type PracticeSetup =
  | { readonly kind: "seed"; readonly seed: number }
  | { readonly kind: "scenario"; readonly id: ScenarioId };

export type PracticeParams =
  | PracticeSetup
  | { readonly kind: "missing-seed" }
  | { readonly kind: "invalid"; readonly reason: string };

export function parsePracticeParams(params: { get(name: string): string | null }): PracticeParams {
  const scenario = params.get("scenario");
  if (scenario !== null) {
    if (isScenarioId(scenario)) return { kind: "scenario", id: scenario };
    return {
      kind: "invalid",
      reason: `Unknown scenario "${scenario}". Known scenarios: ${SCENARIO_IDS.join(", ")}.`,
    };
  }
  const seed = params.get("seed");
  if (seed === null || seed === "") return { kind: "missing-seed" };
  const value = /^\d{1,10}$/.test(seed) ? Number(seed) : NaN;
  if (!(value <= MAX_SEED)) {
    return {
      kind: "invalid",
      reason: `Seed "${seed}" is not a whole number from 0 to ${MAX_SEED}.`,
    };
  }
  return { kind: "seed", seed: value };
}

/** The controller for a setup; p1 is the seat at this screen. */
export function createPracticeController(setup: PracticeSetup): MatchController {
  if (setup.kind === "scenario") return createScenarioController(setup.id);
  return createMatchController({ config: duelConfig(setup.seed), defs: DECK_DEFS, viewer: "p1" });
}

/** A seed for a match started without one; `random` returns [0, 1). */
export function randomSeed(random: () => number = Math.random): number {
  return Math.floor(random() * (MAX_SEED + 1));
}
