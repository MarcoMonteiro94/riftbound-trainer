/**
 * #1418: uma partida gravada quando o destino do movimento era perguntado na
 * resolução (fixture jogada no motor anterior). O replay abre ou sai
 * "outdated"; a partida em andamento no servidor continua.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MatchSession, ReplayDriftError } from "@/lib/sim/online/session";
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

  it("no longer rebuilds after #1540 moved card-played triggers to after resolution (420.4.a)", () => {
    // #1540: o gatilho de Windsinger deixa de ocupar um id antes da carta entrar em jogo,
    // então o registro antigo pede c149 quando o motor novo criou c148.
    expect(() =>
      MatchSession.fromPersisted(
        {
          id: "before-1418",
          config: recorded.config,
          intents: recorded.intents as never,
          seq: undefined,
          status: "finished",
          finalHash: recorded.finalHash,
        } as never,
        replayDefinitions(recorded.config),
      ),
    ).toThrow(ReplayDriftError);
  });
});
