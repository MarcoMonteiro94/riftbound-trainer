/** #1384: a carga em partes dá o mesmo que a de uma vez, e cancela sem deixar resto. */
import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import {
  loadReplayTimeline,
  loadReplayTimelineInParts,
  type MatchReplay,
  type ReplayTimeline,
} from "@/lib/sim/replay";
import { recordedMatch } from "./support/matches";

/** Um relógio que anda 1 ms por leitura: com `sliceMs: 1`, pausa a cada passo. */
function ticking() {
  let time = 0;
  return () => (time += 1);
}

/** O resultado inteiro: passos, marcos, status e o hash de cada estado. */
function whole(timeline: ReplayTimeline) {
  return {
    status: timeline.status,
    lastReliableStep: timeline.lastReliableStep,
    steps: timeline.steps,
    marks: timeline.marks,
    hashes: timeline.steps.map((step) => hashState(timeline.stateAt(step.index))),
  };
}

async function compare(replay: MatchReplay) {
  let pauses = 0;
  const progress: number[] = [];
  const parts = await loadReplayTimelineInParts(replay, {
    viewer: "p1",
    sliceMs: 1,
    now: ticking(),
    pause: async () => void (pauses += 1),
    onProgress: (done, total) => {
      expect(total).toBe(replay.intents.length);
      progress.push(done);
    },
  });
  const once = loadReplayTimeline(replay, { viewer: "p1" });
  expect(whole(parts)).toEqual(whole(once));
  expect(pauses).toBeGreaterThan(0);
  expect(progress).toEqual([...progress].sort((a, b) => a - b));
  return { parts, pauses, progress };
}

describe("replay load in parts (#1384)", () => {
  it("is identical to the load at once", async () => {
    for (let index = 0; index < 4; index += 1) {
      const game = await recordedMatch(220_000 + index * 20, index % 2 ? "random" : "heuristic");
      const { parts, pauses, progress } = await compare(game.replay);
      expect(parts.status).toBe("ok");
      expect(pauses).toBeGreaterThanOrEqual(game.log.length);
      expect(progress.at(-1)).toBe(game.log.length);
    }
  }, 180_000);

  it("stays outdated, cut at the last reliable step, for a tampered replay", async () => {
    const game = await recordedMatch(220_000, "heuristic");
    expect(game.log.length).toBeGreaterThan(55);

    const wrongCheckpoint = {
      ...game.replay,
      checkpoints: game.replay.checkpoints.map((point) =>
        point.step >= 50 ? { ...point, hash: "0000000000000000" } : point,
      ),
    };
    const checked = await compare(wrongCheckpoint);
    expect(checked.parts).toMatchObject({ status: "outdated", lastReliableStep: 25 });
    expect(checked.parts.steps).toHaveLength(26);

    const intents = [...game.replay.intents];
    intents[30] = { type: "endTurn", seat: intents[30]!.seat === "p1" ? "p2" : "p1" };
    const swapped = await compare({ ...game.replay, intents });
    expect(swapped.parts).toMatchObject({ status: "outdated", lastReliableStep: 25 });
  }, 120_000);

  it("stops working when cancelled", async () => {
    const game = await recordedMatch(220_000, "heuristic");
    const abort = new AbortController();
    let pauses = 0;
    let reads = 0;
    const clock = ticking();
    const load = loadReplayTimelineInParts(game.replay, {
      viewer: "p1",
      signal: abort.signal,
      sliceMs: 1,
      now: () => ((reads += 1), clock()),
      pause: async () => {
        pauses += 1;
        if (pauses === 5) abort.abort();
      },
    });
    await expect(load).rejects.toMatchObject({ name: "AbortError" });
    const stopped = { pauses, reads };
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect({ pauses, reads }).toEqual(stopped);
    expect(pauses).toBe(5);

    await expect(
      loadReplayTimelineInParts(game.replay, {
        viewer: "p1",
        signal: abort.signal,
        onProgress: () => expect.unreachable(),
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  }, 60_000);
});
