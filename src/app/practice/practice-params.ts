/**
 * What `/practice` plays, read from its query string: `?seed=<n>` starts a
 * fresh match over the synthetic decks (`&p1=<deck>&p2=<deck>` pick each
 * side's deck, #123), `?scenario=<id>` loads a named
 * scenario (it carries its own seed, so it wins over `?seed=`). Both are
 * deterministic, so E2E runs and shared links reproduce the same table.
 * `&vs=bot` (the default for a seeded match) plays Player 2 with the bot,
 * `&vs=hotseat` keeps both seats on this screen (#123, #132); a scenario is
 * hot-seat unless it asks for the bot.
 */

import {
  createMatchController,
  createScenarioController,
  DEFAULT_PRACTICE_DECKS,
  isPracticeDeckId,
  isScenarioId,
  practiceConfig,
  SCENARIO_IDS,
  type MatchController,
  type PracticeDecks,
  type SavedPracticeDeck,
  type ScenarioId,
} from "@/lib/sim/client";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import type { Seat } from "@/lib/sim/engine";

/** The engine reads the seed as an unsigned 32-bit integer (`seedRng`). */
export const MAX_SEED = 0xffff_ffff;

/** Who plays Player 2: the bot, or a person on the same screen. */
export type PracticeOpponent = "bot" | "hotseat";

export const PRACTICE_OPPONENTS: readonly PracticeOpponent[] = ["bot", "hotseat"];

export type PracticeSetup =
  | {
      readonly kind: "seed";
      readonly seed: number;
      /** Absent: the bot. */
      readonly vs?: PracticeOpponent;
      /** Each side's deck; `DEFAULT_PRACTICE_DECKS` when absent. */
      readonly decks?: PracticeDecks;
    }
  | {
      readonly kind: "scenario";
      readonly id: ScenarioId;
      /** Absent: hot-seat (scenarios are fixtures). */
      readonly vs?: PracticeOpponent;
    };

/** Who plays Player 2 in a setup: the bot for a seeded match, hot-seat for a scenario. */
export function opponentOf(setup: PracticeSetup): PracticeOpponent {
  return setup.vs ?? (setup.kind === "seed" ? "bot" : "hotseat");
}

export type PracticeParams =
  | PracticeSetup
  | { readonly kind: "missing-seed" }
  | { readonly kind: "invalid"; readonly reason: string };

export function parsePracticeParams(
  params: { get(name: string): string | null },
  savedDecks: readonly SavedPracticeDeck[] = [],
): PracticeParams {
  const rawVs = params.get("vs");
  if (rawVs !== null && rawVs !== "" && rawVs !== "bot" && rawVs !== "hotseat") {
    return {
      kind: "invalid",
      reason: `Unknown opponent "${rawVs}". Known opponents: ${PRACTICE_OPPONENTS.join(", ")}.`,
    };
  }
  const explicitVs = rawVs === "bot" || rawVs === "hotseat" ? rawVs : null;
  const scenario = params.get("scenario");
  if (scenario !== null) {
    if (isScenarioId(scenario)) {
      return explicitVs
        ? { kind: "scenario", id: scenario, vs: explicitVs }
        : { kind: "scenario", id: scenario };
    }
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
  const decks = { ...DEFAULT_PRACTICE_DECKS };
  let picked = false;
  for (const seat of ["p1", "p2"] as const satisfies readonly Seat[]) {
    const deck = params.get(seat);
    if (deck === null || deck === "") continue;
    if (!isPracticeDeckId(deck) && !savedDecks.some(({ id }) => id === deck)) {
      return {
        kind: "invalid",
        reason: `Unknown deck "${deck}" for ${seat === "p1" ? "Player 1" : "Player 2"}. Choose an available deck in Practice.`,
      };
    }
    decks[seat] = deck;
    picked = true;
  }
  const base = explicitVs ? ({ kind: "seed", seed: value, vs: explicitVs } as const) : null;
  if (picked) return { kind: "seed", seed: value, ...(base ? { vs: base.vs } : {}), decks };
  return base ?? { kind: "seed", seed: value };
}

/**
 * The link that replays a seeded match: `/practice?seed=<n>`, plus each deck
 * that differs from the default and `vs=hotseat` (the bot is the default), so
 * the plain link stays short.
 */
export function practiceHref(
  seed: number,
  decks: PracticeDecks = DEFAULT_PRACTICE_DECKS,
  vs: PracticeOpponent = "bot",
): string {
  const query = new URLSearchParams({ seed: String(seed) });
  if (vs !== "bot") query.set("vs", vs);
  for (const seat of ["p1", "p2"] as const) {
    if (decks[seat] !== DEFAULT_PRACTICE_DECKS[seat]) query.set(seat, decks[seat]);
  }
  return `/practice?${query.toString()}`;
}

/** The controller for a setup; p1 is the seat at this screen. */
export function createPracticeController(
  setup: PracticeSetup,
  savedDecks: readonly SavedPracticeDeck[] = [],
): MatchController {
  if (setup.kind === "scenario") return createScenarioController(setup.id);
  const decks = setup.decks ?? DEFAULT_PRACTICE_DECKS;
  const p1 = savedDecks.find(({ id }) => id === decks.p1);
  const p2 = savedDecks.find(({ id }) => id === decks.p2);
  return createMatchController({
    config: practiceConfig(setup.seed, decks, savedDecks),
    defs: { ...DECK_DEFS, ...p1?.defs, ...p2?.defs },
    viewer: "p1",
  });
}

/** A seed for a match started without one; `random` returns [0, 1). */
export function randomSeed(random: () => number = Math.random): number {
  return Math.floor(random() * (MAX_SEED + 1));
}
