import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyIntent,
  checkIntent,
  IllegalIntentError,
  REDUCERS,
  cardInstanceId,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

function rejectionCode(state: GameState, intent: unknown): IllegalIntentCode | undefined {
  try {
    applyIntent(state, intent as IntentInput, DEFS);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return undefined;
}

function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== "object") return true;
  if (!Object.isFrozen(value)) return false;
  return Object.values(value).every(isDeepFrozen);
}

describe("applyIntent", () => {
  it.each([
    ["unknown type", { type: "teleport", seat: "p1" }],
    ["bad seat", { type: "concede", seat: "p3" }],
    ["missing seat", { type: "concede" }],
    ["negative expectedSeq", { type: "concede", seat: "p1", expectedSeq: -1 }],
    ["non-integer expectedSeq", { type: "concede", seat: "p1", expectedSeq: 0.5 }],
    ["not an object", "concede"],
    ["null", null],
  ])("rejects an intent with an invalid shape (%s) as invalid_intent", (_, intent) => {
    expect(rejectionCode(makeState(), intent)).toBe("invalid_intent");
  });

  it("rejects an expectedSeq different from state.seq as stale_seq", () => {
    const state = makeState();
    expect(rejectionCode(state, { type: "concede", seat: "p1", expectedSeq: 1 })).toBe("stale_seq");
    const advanced = { ...state, seq: 3 };
    expect(rejectionCode(advanced, { type: "concede", seat: "p1", expectedSeq: 2 })).toBe(
      "stale_seq",
    );
  });

  it("accepts a matching expectedSeq", () => {
    const state = { ...makeState(), seq: 3 };
    const result = applyIntent(state, { type: "concede", seat: "p1", expectedSeq: 3 }, DEFS);
    expect(result.state.seq).toBe(4);
  });

  it("leaves the input state untouched (same rng, same seq) on a rejection", () => {
    const state = makeState();
    const snapshot = structuredClone(state);
    const rng = state.rng;
    expect(() => applyIntent(state, { type: "concede", seat: "p1", expectedSeq: 9 }, DEFS)).toThrow(
      IllegalIntentError,
    );
    expect(state.rng).toBe(rng);
    expect(state.seq).toBe(0);
    expect(state).toEqual(snapshot);
  });

  describe("a rejection thrown inside the reducer", () => {
    afterEach(() => vi.restoreAllMocks());

    it("discards the draft: state, rng and seq are untouched", () => {
      vi.spyOn(REDUCERS, "concede").mockImplementation((draft, _intent, ctx) => {
        draft.rng = { state: 1 };
        draft.seq = 99;
        draft.cards[cardInstanceId("c3")]!.damage = 5;
        draft.players.p1.hand = [];
        return ctx.reject("invalid_target", "rejected after mutating the draft");
      });
      const state = makeState();
      const snapshot = structuredClone(state);
      const rng = state.rng;
      expect(rejectionCode(state, { type: "concede", seat: "p1" })).toBe("invalid_target");
      expect(state.rng).toBe(rng);
      expect(state.seq).toBe(0);
      expect(state).toEqual(snapshot);
      const check = checkIntent(state, { type: "concede", seat: "p1" }, DEFS);
      expect(check.ok ? undefined : check.error.code).toBe("invalid_target");
      expect(state).toEqual(snapshot);
    });
  });

  it("checks the shape before game over, and game over before the seq", () => {
    const over = applyIntent(makeState(), { type: "concede", seat: "p1" }, DEFS).state;
    expect(rejectionCode(over, { type: "nope", seat: "p1" })).toBe("invalid_intent");
    expect(rejectionCode(over, { type: "concede", seat: "p1", expectedSeq: 0 })).toBe("game_over");
  });

  it("carries the code and the raw intent on the error", () => {
    const intent: IntentInput = { type: "concede", seat: "p1", expectedSeq: 9 };
    try {
      applyIntent(makeState(), intent, DEFS);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(IllegalIntentError);
      expect((error as IllegalIntentError).code).toBe("stale_seq");
      expect((error as IllegalIntentError).intent).toBe(intent);
    }
  });

  it("returns a deeply frozen state, increments seq and does not mutate the input", () => {
    const state = makeState();
    const snapshot = structuredClone(state);
    const result = applyIntent(state, { type: "concede", seat: "p1" }, DEFS);
    expect(result.state).not.toBe(state);
    expect(Object.isFrozen(result.state)).toBe(true);
    expect(isDeepFrozen(result.state)).toBe(true);
    expect(result.state.seq).toBe(state.seq + 1);
    expect(state).toEqual(snapshot);
  });

  it("returns the parsed intent (unknown keys stripped)", () => {
    const result = applyIntent(
      makeState(),
      { type: "concede", seat: "p2", extra: 1 } as IntentInput,
      DEFS,
    );
    expect(result.intent).toEqual({ type: "concede", seat: "p2" });
  });

  describe("concede (649-651)", () => {
    it("p1 conceding makes p2 the winner", () => {
      const result = applyIntent(makeState(), { type: "concede", seat: "p1" }, DEFS);
      expect(result.state.status).toEqual({ kind: "finished", winner: "p2", reason: "concede" });
      expect(result.events).toEqual([{ kind: "gameEnded", winner: "p2", reason: "concede" }]);
    });

    it("p2 conceding makes p1 the winner", () => {
      const result = applyIntent(makeState(), { type: "concede", seat: "p2" }, DEFS);
      expect(result.state.status).toEqual({ kind: "finished", winner: "p1", reason: "concede" });
    });

    it("is allowed at any time, even outside the conceding player's turn", () => {
      const state: GameState = { ...makeState(), turn: { ...makeState().turn, number: 2 } };
      const result = applyIntent(state, { type: "concede", seat: "p2" }, DEFS);
      expect(result.state.status.kind).toBe("finished");
    });

    it("is allowed during setup", () => {
      const state: GameState = { ...makeState(), status: { kind: "setup" } };
      const result = applyIntent(state, { type: "concede", seat: "p1" }, DEFS);
      expect(result.state.status).toEqual({ kind: "finished", winner: "p2", reason: "concede" });
    });

    it("rejects any intent after the game ended with game_over", () => {
      const over = applyIntent(makeState(), { type: "concede", seat: "p1" }, DEFS).state;
      expect(rejectionCode(over, { type: "concede", seat: "p1" })).toBe("game_over");
      expect(rejectionCode(over, { type: "concede", seat: "p2" })).toBe("game_over");
      expect(rejectionCode(over, { type: "concede", seat: "p2", expectedSeq: over.seq })).toBe(
        "game_over",
      );
    });
  });
});

describe("checkIntent", () => {
  const over = () => applyIntent(makeState(), { type: "concede", seat: "p1" }, DEFS).state;
  const cases: [string, () => GameState, unknown][] = [
    ["invalid_intent", makeState, { type: "nope", seat: "p1" }],
    ["stale_seq", makeState, { type: "concede", seat: "p1", expectedSeq: 5 }],
    ["game_over", over, { type: "concede", seat: "p2" }],
  ];

  it.each(cases)("returns %s without throwing, like applyIntent", (code, make, intent) => {
    const state = make();
    const snapshot = structuredClone(state);
    const check = checkIntent(state, intent as IntentInput, DEFS);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.error).toBeInstanceOf(IllegalIntentError);
    expect(check.error.code).toBe(code);
    expect(check.error.code).toBe(rejectionCode(state, intent));
    expect(state).toEqual(snapshot);
  });

  it("returns ok for a legal intent and changes nothing", () => {
    const state = makeState();
    const snapshot = structuredClone(state);
    expect(checkIntent(state, { type: "concede", seat: "p1" }, DEFS)).toEqual({ ok: true });
    expect(state).toEqual(snapshot);
  });
});
