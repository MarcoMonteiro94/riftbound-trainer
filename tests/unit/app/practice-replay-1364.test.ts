// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPersistedController, persistMatch } from "@/app/practice/practice-persistence";
import type { PracticeSetup } from "@/app/practice/practice-params";
import { createMemoryBackend, type OfflineBackend } from "@/lib/offline/idb";
import {
  listTrainingReplays,
  MAX_TRAINING_REPLAYS,
  readTrainingReplay,
  saveTrainingReplay,
} from "@/lib/offline/replays";
import { clearMatchResults, readMatchResults, type MatchController } from "@/lib/sim/client";
import { hashState, SEATS, type IntentInput } from "@/lib/sim/engine";
import { loadReplayTimeline, type MatchReplay } from "@/lib/sim/replay";

const SETUP: PracticeSetup = { kind: "seed", seed: 3, vs: "bot" };

function advance(controller: MatchController, times: number): void {
  for (let i = 0; i < times; i++) {
    const legal = SEATS.flatMap((seat) => controller.legalIntents(seat)).filter(
      (intent) => intent.type !== "concede",
    );
    const intent: IntentInput =
      legal.find((o) => o.type === "mulligan" && o.cardIds.length === 0) ??
      legal.find((o) => o.type === "playCard") ??
      legal[0]!;
    expect(controller.dispatch(intent).ok).toBe(true);
  }
}

beforeEach(() => {
  window.localStorage.clear();
  clearMatchResults();
});

describe("training replays (#1364)", () => {
  it("stores the moves that stood after undo and redo, and drops it when undone", async () => {
    const controller = createPersistedController(SETUP);
    const stop = persistMatch(controller, { setup: SETUP });
    advance(controller, 30);
    expect(controller.undo()).toBe(true);
    expect(controller.undo()).toBe(true);
    expect(controller.redo()).toBe(true);
    advance(controller, 3);
    expect(controller.dispatch({ type: "concede", seat: "p1" }).ok).toBe(true);
    const { intents, applied } = controller.exportHistory();
    const finalHash = hashState(controller.getState());
    const id = readMatchResults()[0]!.id;
    stop();

    const replay = await vi.waitFor(async () => {
      const found = await readTrainingReplay(id);
      expect(found).not.toBeNull();
      return found!;
    });
    expect(replay.intents).toEqual(intents.slice(0, applied));
    expect(replay.finalHash).toBe(finalHash);
    expect(replay.players).toEqual({ p1: "You", p2: "Bot" });
    const timeline = loadReplayTimeline(replay, { viewer: "p1" });
    expect(timeline.status).toBe("ok");
    expect(hashState(timeline.stateAt(applied))).toBe(finalHash);

    clearMatchResults();
    await vi.waitFor(async () => expect(await listTrainingReplays()).toEqual([]));
  });

  it("stores nothing for a same-device match", async () => {
    const setup: PracticeSetup = { kind: "seed", seed: 4, vs: "hotseat" };
    const controller = createPersistedController(setup);
    const stop = persistMatch(controller, { setup });
    advance(controller, 3);
    controller.dispatch({ type: "concede", seat: "p1" });
    stop();
    await saveTrainingReplay("flush", () => Promise.reject(new Error("flush")));
    expect(await listTrainingReplays()).toEqual([]);
  });

  it(`keeps the last ${MAX_TRAINING_REPLAYS} and ignores a full storage`, async () => {
    const backend = createMemoryBackend();
    const build = async () => ({ v: 1 }) as unknown as MatchReplay;
    for (let index = 0; index < MAX_TRAINING_REPLAYS + 3; index += 1) {
      await saveTrainingReplay(`m${index}`, build, backend);
    }
    const ids = await listTrainingReplays(backend);
    expect(ids).toHaveLength(MAX_TRAINING_REPLAYS);
    expect(ids[0]).toBe(`m${MAX_TRAINING_REPLAYS + 2}`);
    expect(await backend.get("history", "trainingReplay.m0")).toBeUndefined();

    const full: OfflineBackend = {
      ...backend,
      put: () => Promise.reject(new DOMException("full", "QuotaExceededError")),
    };
    await expect(saveTrainingReplay("late", build, full)).resolves.toBeUndefined();
  });
});
