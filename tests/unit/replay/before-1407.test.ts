/**
 * #1407: um replay gravado quando as escolhas do [Repeat] eram feitas na
 * resolução (fixture jogada no motor anterior) abre ou sai "outdated".
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matchReplaySchema } from "@/lib/sim/replay/format";
import { loadReplayTimeline } from "@/lib/sim/replay/timeline";

const recorded = matchReplaySchema.parse(
  JSON.parse(readFileSync("tests/fixtures/replays/before-1407.json", "utf8")),
);

describe("a replay recorded before #1407", () => {
  it.each(["p1", "p2"] as const)("is reported as outdated to %s, without throwing", (viewer) => {
    const timeline = loadReplayTimeline(recorded, { viewer });
    expect(timeline.status).toBe("outdated");
    expect(timeline.steps.length).toBeLessThan(recorded.intents.length);
    const last = timeline.lastReliableStep;
    if (last !== null) expect(() => timeline.stateAt(last)).not.toThrow();
  });
});
