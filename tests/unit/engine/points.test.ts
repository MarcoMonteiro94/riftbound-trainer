import { produce, type Draft } from "immer";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RULES,
  applyIntent,
  CLEANUP_STEPS,
  gainPoints,
  IllegalIntentError,
  InternalEngineError,
  losePoints,
  markCleanup,
  runTasks,
  winGame,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

/** `makeState` with the given points. */
function withPoints(p1: number, p2: number, state: GameState = makeState()): GameState {
  return produce(state, (draft) => {
    draft.players.p1.points = p1;
    draft.players.p2.points = p2;
  });
}

/** Run `fn` on a draft of `state` and return the next state and what it returned. */
function on<T>(state: GameState, fn: (draft: Draft<GameState>) => T): { state: GameState; out: T } {
  let out!: T;
  const next = produce(state, (draft) => {
    out = fn(draft);
  });
  return { state: next, out };
}

/** Mark a Cleanup and run the Tasks: the next Cleanup, as the engine runs it. */
function nextCleanup(state: GameState): { state: GameState; out: GameEvent[] } {
  return on(state, (draft) => {
    markCleanup(draft, "boardChange");
    return runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
  });
}

/** A rune in p1's base, so `activateRune exhaust` is an intent that marks a Cleanup. */
function withRune(state: GameState): GameState {
  return produce(state, (draft) => {
    draft.players.p1.base.push(draft.players.p1.runeDeck.shift()!);
  });
}
const EXHAUST: IntentInput = { type: "activateRune", seat: "p1", runeId: "c4", ability: "exhaust" };

function rejectionCode(state: GameState, intent: IntentInput): IllegalIntentCode | undefined {
  try {
    applyIntent(state, intent, DEFS);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return undefined;
}

afterEach(() => vi.restoreAllMocks());

describe("gainPoints and losePoints (194)", () => {
  it("gainPoints adds the points and emits pointsGained", () => {
    const { state, out } = on(makeState(), (draft) => gainPoints(draft, "p1", 2, "effect"));
    expect(state.players.p1.points).toBe(2);
    expect(state.players.p2.points).toBe(0);
    expect(out).toEqual([{ kind: "pointsGained", seat: "p1", amount: 2 }]);
  });

  it("gaining 0 points changes nothing and emits nothing", () => {
    const { state, out } = on(makeState(), (draft) => gainPoints(draft, "p1", 0, "effect"));
    expect(state.players.p1.points).toBe(0);
    expect(out).toEqual([]);
  });

  it("losePoints at 0 points changes nothing and emits nothing (194.4.a–b)", () => {
    const before = makeState();
    const { state, out } = on(before, (draft) => losePoints(draft, "p1", 2, "effect"));
    expect(state).toBe(before);
    expect(out).toEqual([]);
  });

  it("losing 3 with 1 point leaves 0 and reports the 1 point lost (194.4.a)", () => {
    const { state, out } = on(withPoints(1, 0), (draft) => losePoints(draft, "p1", 3, "effect"));
    expect(state.players.p1.points).toBe(0);
    expect(out).toEqual([{ kind: "pointsLost", seat: "p1", amount: 1 }]);
  });

  it("losePoints subtracts when there are enough points", () => {
    const { state, out } = on(withPoints(5, 0), (draft) => losePoints(draft, "p1", 2, "effect"));
    expect(state.players.p1.points).toBe(3);
    expect(out).toEqual([{ kind: "pointsLost", seat: "p1", amount: 2 }]);
  });

  it.each([-1, 1.5, Number.NaN])("rejects an amount of %s as an engine bug", (amount) => {
    expect(() => on(makeState(), (draft) => gainPoints(draft, "p1", amount, "effect"))).toThrow(
      InternalEngineError,
    );
    expect(() => on(makeState(), (draft) => losePoints(draft, "p1", amount, "effect"))).toThrow(
      InternalEngineError,
    );
  });
});

describe("winGame (195–196)", () => {
  it("finishes the game, discards the Tasks and the pending decision, and emits gameEnded", () => {
    const { state, out } = on(makeState(), (draft) => {
      markCleanup(draft, "boardChange");
      return winGame(draft, "p2", "victory");
    });
    expect(state.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
    expect(state.pendingTasks).toEqual([]);
    expect(state.pendingDecision).toBeNull();
    expect(state.chain.priority).toBeNull();
    expect(out).toEqual({ kind: "gameEnded", winner: "p2", reason: "victory" });
  });

  it("refuses to end a game that is already over", () => {
    const over = on(makeState(), (draft) => winGame(draft, "p1", "victory")).state;
    expect(() => on(over, (draft) => winGame(draft, "p2", "victory"))).toThrow(InternalEngineError);
  });
});

describe("victory in the Cleanup (323.1, 474)", () => {
  it("p1 = 8, p2 = 3: the next Cleanup ends the game with p1 the winner", () => {
    const { state, out } = nextCleanup(withPoints(8, 3));
    expect(state.status).toEqual({ kind: "finished", winner: "p1", reason: "victory" });
    expect(out).toContainEqual({ kind: "gameEnded", winner: "p1", reason: "victory" });
  });

  it("p1 = 8, p2 = 8: nobody wins, the game goes on", () => {
    const { state, out } = nextCleanup(withPoints(8, 8));
    expect(state.status).toEqual({ kind: "playing" });
    expect(out.some((event) => event.kind === "gameEnded")).toBe(false);
  });

  it("p1 = 9, p2 = 8: p1 wins", () => {
    const { state } = nextCleanup(withPoints(9, 8));
    expect(state.status).toEqual({ kind: "finished", winner: "p1", reason: "victory" });
  });

  it("p2 = 8, p1 = 7: p2 wins", () => {
    const { state } = nextCleanup(withPoints(7, 8));
    expect(state.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
  });

  it("below the Victory Score nobody wins, even with more points", () => {
    const { state } = nextCleanup(withPoints(7, 0));
    expect(state.status).toEqual({ kind: "playing" });
  });

  it("reads the Victory Score from the state", () => {
    const { state } = nextCleanup({ ...withPoints(5, 2), victoryScore: 5 });
    expect(state.status).toEqual({ kind: "finished", winner: "p1", reason: "victory" });
  });

  it("does not run the steps after victory, nor further Cleanups or Tasks (196)", () => {
    const later = vi.spyOn(CLEANUP_STEPS, "killLethalDamage");
    const last = vi.spyOn(CLEANUP_STEPS, "startCombat");
    const { state, out } = on(withPoints(8, 3), (draft) => {
      markCleanup(draft, "boardChange");
      markCleanup(draft, "phaseTransition", { special: "ending" });
      return runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
    });
    expect(later).not.toHaveBeenCalled();
    expect(last).not.toHaveBeenCalled();
    expect(out.filter((event) => event.kind === "cleanup")).toHaveLength(1);
    expect(out.at(-1)).toEqual({ kind: "gameEnded", winner: "p1", reason: "victory" });
    expect(state.pendingTasks).toEqual([]);
  });

  it("runTasks does nothing once the game is finished", () => {
    const over = on(makeState(), (draft) => winGame(draft, "p1", "concede")).state;
    const { state, out } = on(over, (draft) => {
      draft.pendingTasks.push({ kind: "cleanup", special: null, reasons: ["boardChange"] });
      return runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
    });
    expect(out).toEqual([]);
    expect(state.pendingTasks).toEqual([]);
  });
});

describe("the end of the game through applyIntent", () => {
  it("ends the game in the intent's Cleanup and rejects every later intent with game_over", () => {
    const { state, events } = applyIntent(withRune(withPoints(8, 3)), EXHAUST, DEFS);
    expect(state.status).toEqual({ kind: "finished", winner: "p1", reason: "victory" });
    expect(events.filter((event) => event.kind === "cleanup")).toHaveLength(1);
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner: "p1", reason: "victory" });
    expect(state.pendingTasks).toEqual([]);
    expect(state.chain.priority).toBeNull();

    expect(rejectionCode(state, { type: "endTurn", seat: "p1" })).toBe("game_over");
    expect(rejectionCode(state, { type: "concede", seat: "p2" })).toBe("game_over");
    expect(rejectionCode(state, { type: "concede", seat: "p1" })).toBe("game_over");
  });

  it("a tie at 8 keeps the game going after the intent", () => {
    const { state, events } = applyIntent(withRune(withPoints(8, 8)), EXHAUST, DEFS);
    expect(state.status).toEqual({ kind: "playing" });
    expect(events.some((event) => event.kind === "gameEnded")).toBe(false);
  });
});
