/** #1440: os passos guardados tocam a partida inteira sem refazer nada. */
import { beforeAll, describe, expect, it } from "vitest";
import { decodeFrozenReplay, encodeFrozenReplay } from "@/lib/db/frozen-replay-codec";
import { resolveSeatNames } from "@/lib/sim/client/seat-names";
import type { CardDefinitionMap } from "@/lib/sim/engine";
import { loadReplayTimeline, type MatchReplay } from "@/lib/sim/replay";
import { freezeReplay } from "@/lib/sim/replay/freeze";
import {
  completeTable,
  frozenPlayback,
  pack,
  readPackedReplay,
  replayForReader,
  type FrozenReplay,
} from "@/lib/sim/replay/frozen";
import { buildReplayModel } from "@/lib/sim/replay/player-model";
import { replayFrame } from "@/lib/sim/replay/table";
import { recordedMatch } from "./support/matches";

let replay: MatchReplay;
let defs: CardDefinitionMap;
let frozen: FrozenReplay;

beforeAll(async () => {
  ({ replay, defs } = await recordedMatch(1, "heuristic"));
  frozen = (await freezeReplay(replay, defs))!;
}, 60_000);

/** Uma carta jogada na partida passa a custar e valer outra coisa. */
function changedCards(): CardDefinitionMap {
  return Object.fromEntries(
    Object.entries(defs).map(([id, def]) => [
      id,
      def.type === "unit" ? { ...def, might: (def.might ?? 0) + 3, name: `${def.name}!` } : def,
    ]),
  );
}

async function stored(viewer: "p1" | "p2", spectator = false) {
  const read = await decodeFrozenReplay(await encodeFrozenReplay(frozen));
  return readPackedReplay(pack(replayForReader(read, viewer, spectator)))!;
}

describe("stored replay steps (#1440)", () => {
  it(
    "plays the whole match after a card changes, while the moves alone no longer do",
    {
      timeout: 60_000,
    },
    async () => {
      const changed = changedCards();
      expect(loadReplayTimeline(replay, { viewer: "p1", defs: changed }).status).toBe("outdated");

      const { timeline, frameAt } = frozenPlayback(await stored("p1"), replay.players);
      expect(timeline.status).toBe("ok");
      expect(timeline.steps).toHaveLength(replay.intents.length + 1);
      for (const step of timeline.steps) {
        expect(() => frameAt(step.index, step.index % 2 === 0)).not.toThrow();
      }
      expect(frameAt(timeline.steps.length - 1, true).winner).not.toBeNull();
    },
  );

  it.each([
    ["p1", false],
    ["p2", false],
    ["p1", true],
  ] as const)(
    "shows %s (spectator %s) what replaying shows",
    { timeout: 60_000 },
    async (viewer, spectator) => {
      const live = loadReplayTimeline(replay, { viewer, spectator, defs });
      const { timeline, frameAt } = frozenPlayback(await stored(viewer, spectator), replay.players);
      expect(timeline.steps).toEqual(live.steps);
      expect(timeline.marks).toEqual(live.marks);
      expect(buildReplayModel(timeline, timeline.steps.length)).toEqual(
        buildReplayModel(live, replay.intents.length + 1),
      );
      const names = resolveSeatNames(replay.players);
      for (let step = 0; step < timeline.steps.length; step += 7) {
        for (const openHands of [true, false]) {
          const options = { replay, defs, names, viewer, openHands };
          const expected = replayFrame(live.stateAt(step), options);
          // JSON: o que foi guardado não distingue `undefined` de ausente.
          expect(JSON.parse(JSON.stringify(frameAt(step, openHands)))).toMatchObject(
            JSON.parse(JSON.stringify(expected)),
          );
        }
      }
    },
  );

  it("never sends a hidden hand in the closed table, nor another reader's log", async () => {
    const reader = await stored("p2");
    expect(reader.steps.every((step) => step.tables[1].opponent.hand.every((c) => c.hidden))).toBe(
      true,
    );
    expect(reader.steps.every((step) => step.tables[0].viewer === "p2")).toBe(true);
    expect(Array.isArray(reader.steps[1]!.lines)).toBe(true);
  });

  it("fills a field that did not exist when the match was stored", () => {
    const old = JSON.parse(JSON.stringify(frozen.steps.at(-1)!.tables.p1[0]));
    delete old.victoryScore;
    delete old.you.banishment;
    delete old.you.legend.keywords;
    delete old.battlefields[0].gear;
    const table = completeTable(old);
    expect(table.victoryScore).toBe(8);
    expect(table.you.banishment).toEqual([]);
    expect(table.you.legend!.keywords).toEqual([]);
    expect(table.battlefields[0]!.gear).toEqual([]);
  });

  it("ignores a format it does not know", () => {
    expect(readPackedReplay(pack({ ...replayForReader(frozen, "p1", false), v: 2 }))).toBeNull();
    expect(readPackedReplay({ root: [9], nodes: [] })).toBeNull();
    expect(readPackedReplay(undefined)).toBeNull();
  });

  it("stores nothing for a match that does not replay the same", async () => {
    expect(await freezeReplay({ ...replay, finalHash: "0".repeat(16) }, defs)).toBeNull();
  }, 60_000);
});
