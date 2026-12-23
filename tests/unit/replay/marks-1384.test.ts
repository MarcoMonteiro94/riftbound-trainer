/** #1384: os marcos de ponto (conquista, Hold e os demais) somam o placar final. */
import { describe, expect, it } from "vitest";
import { loadReplayTimeline } from "@/lib/sim/replay";
import { recordedMatch } from "./support/matches";

describe("replay point marks (#1384)", () => {
  it("marks a point scored by Hold", async () => {
    let holds = 0;
    for (let seed = 1; seed <= 6; seed += 1) {
      const { replay } = await recordedMatch(200_000 + seed, "heuristic");
      const timeline = loadReplayTimeline(replay, { viewer: "p1" });
      const held = timeline.steps.filter((step) =>
        step.lines.some((line) => / held .* and scored/.test(line.text)),
      );
      for (const step of held) {
        expect(timeline.marks).toContainEqual(
          expect.objectContaining({ step: step.index, kind: "hold" }),
        );
      }
      holds += held.length;
    }
    expect(holds).toBeGreaterThan(0);
  }, 120_000);
});
