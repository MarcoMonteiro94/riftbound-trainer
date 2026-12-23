import { describe, expect, it } from "vitest";
import "@/lib/sim/engine";
import { matchReplaySchema } from "@/lib/sim/replay/format";
import { loadReplayTimeline } from "@/lib/sim/replay/timeline";
import recorded from "./fixtures/before-1400.json";

/** Replays gravados antes da #1400 (Portal e Sett, pagando pelo pool) abrem ou saem "outdated". */
describe("replays recorded before #1400", () => {
  it.each(["portal", "sett"] as const)("opens the %s replay without throwing", (name) => {
    const replay = matchReplaySchema.parse(recorded[name]);
    const timeline = loadReplayTimeline(replay, { viewer: "p1" });
    expect(["ok", "outdated"]).toContain(timeline.status);
    // Os passos que existem são abríveis.
    expect(timeline.stateAt(timeline.steps.length - 1)).toBeDefined();
    console.log(name, timeline.status, timeline.steps.length, replay.intents.length);
  });
});
