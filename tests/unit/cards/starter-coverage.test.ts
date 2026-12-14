/** Supplemental strategy coverage: the existing heuristic bot, not a new bot implementation. */
import { describe, expect, it } from "vitest";
import { heuristicBot } from "@/lib/sim/ai";
import { playStarterMatch, type StarterMatchRun } from "./support/starter-match";
import { MAX_STEPS, STARTER_SEEDS, printStarterCoverage } from "./support/starter-coverage";

describe("starter matches with the heuristic bot (#106)", () => {
  const runs: StarterMatchRun[] = [];
  it.each(STARTER_SEEDS)(
    "seed %i: reaches victory with conservation at every step",
    (seed) => {
      const run = playStarterMatch(
        seed,
        { p1: heuristicBot, p2: heuristicBot },
        { maxSteps: MAX_STEPS, checkEveryIntent: false },
      );
      runs.push(run);
      expect(run.finished, `No winner after ${MAX_STEPS} steps`).toBe(true);
      expect(["p1", "p2"]).toContain(run.winner);
      expect(run.state.status).toMatchObject({ kind: "finished", reason: "victory" });
    },
    120_000,
  );

  it("reports supplemental coverage without claiming every card is played by this strategy", () => {
    expect(runs).toHaveLength(20);
    printStarterCoverage("Heuristic", runs);
  });
});
