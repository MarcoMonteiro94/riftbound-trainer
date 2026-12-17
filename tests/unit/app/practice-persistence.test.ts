// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { hashState, SEATS, type IntentInput } from "@/lib/sim/engine";
import {
  ACTIVE_MATCH_KEY,
  readActiveMatch,
  readMatchResults,
  type MatchController,
} from "@/lib/sim/client";
import {
  createPersistedController,
  persistMatch,
  practiceMatchKey,
} from "@/app/practice/practice-persistence";
import { createPracticeController, type PracticeSetup } from "@/app/practice/practice-params";

const SETUP: PracticeSetup = { kind: "seed", seed: 3, vs: "hotseat" };

function advance(controller: MatchController, times: number): void {
  for (let i = 0; i < times; i++) {
    const seat = SEATS.find((s) =>
      controller.legalIntents(s).some((intent) => intent.type !== "concede"),
    )!;
    const options = controller.legalIntents(seat).filter((intent) => intent.type !== "concede");
    const intent: IntentInput =
      options.find((o) => o.type === "mulligan" && o.cardIds.length === 0) ??
      options.find((o) => o.type === "playCard") ??
      options[0]!;
    expect(controller.dispatch(intent).ok).toBe(true);
  }
}

beforeEach(() => window.localStorage.clear());

describe("practice persistence (#600)", () => {
  it("saves after each intent and a reload resumes the same hash with undo/redo", () => {
    const first = createPersistedController(SETUP);
    const stop = persistMatch(first, { setup: SETUP });
    advance(first, 8);
    first.undo();
    stop();

    const saved = readActiveMatch();
    expect(saved?.key).toBe(practiceMatchKey(SETUP));
    expect(saved?.href).toContain("seed=3");

    const reloaded = createPersistedController(SETUP);
    expect(hashState(reloaded.getState())).toBe(hashState(first.getState()));
    expect(reloaded.getHistory().position).toBe(first.getHistory().position);
    expect(reloaded.canRedo()).toBe(true);
    expect(reloaded.getLog()).toEqual(first.getLog());
  });

  it("does not resume a save of another setup, and keeps it until a first move", () => {
    const first = createPersistedController(SETUP);
    persistMatch(first, { setup: SETUP });
    advance(first, 4);
    const other: PracticeSetup = { kind: "seed", seed: 4, vs: "hotseat" };
    const fresh = createPersistedController(other);
    expect(fresh.getHistory().total).toBe(0);
    persistMatch(fresh, { setup: other });
    expect(readActiveMatch()?.key).toBe(practiceMatchKey(SETUP));
    advance(fresh, 1);
    expect(readActiveMatch()?.key).toBe(practiceMatchKey(other));
  });

  it("discards a save that no longer replays to its hash", () => {
    const first = createPersistedController(SETUP);
    persistMatch(first, { setup: SETUP });
    advance(first, 4);
    const saved = JSON.parse(window.localStorage.getItem(ACTIVE_MATCH_KEY)!);
    saved.hash = "drifted";
    window.localStorage.setItem(ACTIVE_MATCH_KEY, JSON.stringify(saved));
    const reloaded = createPersistedController(SETUP);
    expect(reloaded.getHistory().total).toBe(0);
    expect(readActiveMatch()).toBeNull();
  });

  it("discards a corrupt log instead of crashing", () => {
    const first = createPersistedController(SETUP);
    persistMatch(first, { setup: SETUP });
    advance(first, 4);
    const saved = JSON.parse(window.localStorage.getItem(ACTIVE_MATCH_KEY)!);
    saved.intents = [{ type: "nope" }];
    saved.applied = 1;
    window.localStorage.setItem(ACTIVE_MATCH_KEY, JSON.stringify(saved));
    expect(createPersistedController(SETUP).getHistory().total).toBe(0);
  });

  it("records a finished match once, with its details", () => {
    const controller = createPersistedController(SETUP);
    persistMatch(controller, {
      setup: SETUP,
      now: () => new Date("2026-12-17T12:00:00.000Z"),
    });
    advance(controller, 2);
    expect(controller.dispatch({ type: "concede", seat: "p2" }).ok).toBe(true);
    const [result, ...rest] = readMatchResults();
    expect(rest).toEqual([]);
    expect(result).toMatchObject({
      seed: 3,
      vs: "hotseat",
      winner: "p1",
      reason: "concede",
      endedAt: "2026-12-17T12:00:00.000Z",
    });
    expect(result!.href).toContain("seed=3");
    expect(result!.opponent.length).toBeGreaterThan(0);
    // Finished: only the result stays; reopening the same setup starts a new match.
    expect(readActiveMatch()).toBeNull();
    const again = createPersistedController(SETUP);
    expect(again.getHistory().total).toBe(0);
    expect(again.getState().status.kind).not.toBe("finished");
    persistMatch(again, { setup: SETUP });
    expect(readMatchResults()).toHaveLength(1);
  });

  it("a rematch starts clean and the finished match stays listed", () => {
    const controller = createPersistedController(SETUP);
    const stop = persistMatch(controller, { setup: SETUP });
    advance(controller, 1);
    controller.dispatch({ type: "concede", seat: "p1" });
    stop();
    const rematch = createPracticeController(SETUP);
    persistMatch(rematch, { setup: SETUP });
    expect(readActiveMatch()).toBeNull();
    expect(readMatchResults()).toHaveLength(1);
    advance(rematch, 1);
    expect(readActiveMatch()?.applied).toBe(1);
  });

  it("scenarios are not saved", () => {
    const setup: PracticeSetup = { kind: "scenario", id: "abandoned-hall" };
    const controller = createPersistedController(setup);
    persistMatch(controller, { setup });
    expect(readActiveMatch()).toBeNull();
  });

  it("survives blocked storage", () => {
    const blocked = {
      getItem: () => {
        throw new Error("x");
      },
      setItem: () => {
        throw new Error("x");
      },
      removeItem: () => {
        throw new Error("x");
      },
    } as unknown as Storage;
    const controller = createPersistedController(SETUP, [], blocked);
    expect(() => persistMatch(controller, { setup: SETUP, store: blocked })).not.toThrow();
    expect(() => advance(controller, 3)).not.toThrow();
  });
});
