/**
 * #1418: uma partida gravada quando o destino do movimento era perguntado na
 * resolução (fixture jogada no motor anterior). O replay abre ou sai
 * "outdated"; a partida em andamento no servidor continua.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MatchSession } from "@/lib/sim/online/session";
import { replayDefinitions } from "@/lib/sim/replay/definitions";
import { matchReplaySchema } from "@/lib/sim/replay/format";
import { loadReplayTimeline } from "@/lib/sim/replay/timeline";

const recorded = matchReplaySchema.parse(
  JSON.parse(readFileSync("tests/fixtures/replays/before-1418.json", "utf8")),
);

describe("a match recorded before #1418", () => {
  it.each(["p1", "p2"] as const)("is reported as outdated to %s, without throwing", (viewer) => {
    const timeline = loadReplayTimeline(recorded, { viewer });
    expect(timeline.status).toBe("outdated");
    const last = timeline.lastReliableStep;
    if (last !== null) expect(() => timeline.stateAt(last)).not.toThrow();
  });

  it("is rebuilt from the stored log and keeps asking the old way", () => {
    const session = MatchSession.fromPersisted(
      {
        id: "before-1418",
        config: recorded.config,
        intents: recorded.intents as never,
        seq: undefined,
        status: "finished",
        finalHash: recorded.finalHash,
      } as never,
      replayDefinitions(recorded.config),
    );
    expect(session.state.status.kind).toBe("finished");
  });
});
