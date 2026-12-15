/** Real decks, uniform seeded random choices, exhaustive legal-intent acceptance (#106). */
import { describe, expect, it } from "vitest";
import { randomBot } from "@/lib/sim/ai";
import { replay, hashState } from "@/lib/sim/engine";
import { starterMatchSetup } from "@/lib/sim/cards";
import { playStarterMatch, type StarterMatchRun } from "./support/starter-match";
import {
  MAX_STEPS,
  RANDOM_GAPS,
  STARTER_SEEDS,
  printStarterCoverage,
  starterCoverage,
} from "./support/starter-coverage";

// Recorded with match seeds 1–3 and the separate bot seed 0xb07.
const PINNED: Readonly<Record<number, string>> = {
  1: "0f7e4191e78d82d8",
  2: "e118c28c10502e18",
  3: "d2486aa930e26ee9",
};

describe("starter matches: Annie × Garen with the real cards (#106)", () => {
  const runs: StarterMatchRun[] = [];

  it.each(STARTER_SEEDS)(
    "seed %i: wins, conserves cards and accepts every legal intent of both seats",
    (seed) => {
      const run = playStarterMatch(
        seed,
        { p1: randomBot, p2: randomBot },
        { maxSteps: MAX_STEPS, checkEveryIntent: true },
      );
      runs.push(run);
      expect(run.finished, `No winner after ${MAX_STEPS} steps`).toBe(true);
      expect(["p1", "p2"]).toContain(run.winner);
      expect(run.state.status).toMatchObject({ kind: "finished", reason: "victory" });
      expect(run.intentsChecked).toBeGreaterThanOrEqual(run.steps);
      if (PINNED[seed]) {
        const { config, defs, rules } = starterMatchSetup(seed);
        // Exercise the serialized replay boundary, not shared in-memory objects.
        const log = JSON.parse(JSON.stringify(run.log));
        const replayed = replay(config, log, defs, rules).state;
        expect(hashState(replayed)).toBe(run.hash);
        expect(run.hash).toBe(PINNED[seed]);
      }
    },
    120_000,
  );

  it("reports every distinct card and requires an explicit reason for every coverage gap", () => {
    expect(runs).toHaveLength(20);
    printStarterCoverage("Uniform random", runs);
    const missing = starterCoverage(runs).filter(
      ({ plays, setupReason }) => plays === 0 && !setupReason,
    );
    expect(missing.filter(({ name }) => !RANDOM_GAPS[name])).toEqual([]);
    for (const { name } of missing) expect(RANDOM_GAPS[name]!.length).toBeGreaterThan(20);
  });
});
