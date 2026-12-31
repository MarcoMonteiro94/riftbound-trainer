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

// Recorded with match seeds 1–3 and the separate bot seed 0xb07. #1388: a trigger that
// chooses Pouty Poro now pays its Deflect (seed 1). #1540 (420.4.a): "when you play" triggers
// wait for the spell to resolve (seeds 1 and 3 re-pinned; seed 2 ends before a difference).
const PINNED: Readonly<Record<number, string>> = {
  1: "0d3d415a8dec13b4",
  2: "e96c561320aa3159",
  3: "31b75499a195670a",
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
