import { produce } from "immer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  applyIntent,
  cardInstanceId,
  checkIntent,
  CLEANUP_STEPS,
  DECISION_KINDS,
  DEFAULT_RULES,
  engineRules,
  IllegalIntentError,
  InternalEngineError,
  projectState,
  requestDecision,
  type CleanupStep,
  type DecisionKind,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const id = cardInstanceId;

/* ---------------------------------------------------------------- */
/*  A fake decision kind and a fake Task that asks for it           */
/* ---------------------------------------------------------------- */

/** Answers given to the fake kinds, in order. */
const answered: string[] = [];
/** Battlefields given to the fake `chooseBattlefield` continuation, in order. */
const chosen: string[] = [];

const fakePick: DecisionKind<string> = {
  answerSchema: z.string(),
  isLegal: (_state, decision, answer) => decision.options.includes(answer),
  resume: (draft, answer, { decision }) => {
    answered.push(answer);
    // A visible effect: the deciding seat scores one point.
    draft.players[decision.seat].points += 1;
  },
};

const fakeSplit: DecisionKind<number[]> = {
  answerSchema: z.array(z.number().int().min(0)),
  isLegal: (_state, decision, answer) => {
    const [total] = decision.options as number[];
    return answer.reduce((sum, part) => sum + part, 0) === total;
  },
  // Splitting 0 has one answer; any other total is a real choice.
  soleAnswer: (_state, options) => (options[0] === 0 ? [0, 0] : undefined),
  resume: (_draft, answer) => {
    answered.push(answer.join("+"));
  },
};

/** The rules of these tests: the fake kinds and a fake battlefield choice travel in them. */
const RULES = engineRules({
  decisionKinds: { fakePick: fakePick as DecisionKind, fakeSplit: fakeSplit as DecisionKind },
  battlefieldChoices: {
    fakeShowdown: (_draft, battlefield) => {
      chosen.push(battlefield);
    },
  },
});

beforeEach(() => {
  answered.length = 0;
  chosen.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** p1 with a ready rune on its Base, so `activateRune` marks a Cleanup. */
/** The Cleanup steps, typed as steps so a no-op one can be replaced by a real one. */
const STEPS = CLEANUP_STEPS as Record<keyof typeof CLEANUP_STEPS, CleanupStep>;

function withRune(state: GameState = makeState()): GameState {
  return produce(state, (draft) => {
    const rune = draft.players.p1.runeDeck.shift()!;
    draft.players.p1.base.push(rune);
  });
}

const EXHAUST: IntentInput = { type: "activateRune", seat: "p1", runeId: "c4", ability: "exhaust" };

/**
 * Replace the last Cleanup step with one that asks `seat` to pick among
 * `options`, once per match, as Showdown and Combat will at 323.11–323.12.
 */
function taskAsks(seat: Seat, options: string[]): { runs: () => number } {
  let asked = false;
  let runs = 0;
  const step: CleanupStep = (draft, ctx) => {
    runs += 1;
    if (asked) return false;
    asked = true;
    requestDecision(draft, seat, "fakePick", options, ctx);
    return true;
  };
  vi.spyOn(STEPS, "startCombat").mockImplementation(step);
  return { runs: () => runs };
}

function expectRejected(state: GameState, intent: IntentInput, code: IllegalIntentCode): void {
  let error: unknown;
  try {
    applyIntent(state, intent, DEFS, RULES);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(IllegalIntentError);
  expect((error as IllegalIntentError).code).toBe(code);
}

/** The state right after a Task asked p1 to pick "a" or "b". */
function pending(): { state: GameState; events: GameEvent[]; runs: () => number } {
  const { runs } = taskAsks("p1", ["a", "b"]);
  const { state, events } = applyIntent(withRune(), EXHAUST, DEFS, RULES);
  return { state, events, runs };
}

function decide(state: GameState, seat: Seat, answer: unknown): IntentInput {
  return { type: "decide", seat, decisionId: state.pendingDecision!.id, answer };
}

/* ---------------------------------------------------------------- */
/*  Asking (333–335)                                                */
/* ---------------------------------------------------------------- */

describe("requestDecision with two options", () => {
  it("leaves the decision pending in the state", () => {
    const { state, events } = pending();
    expect(state.pendingDecision).toMatchObject({
      seat: "p1",
      kind: "fakePick",
      options: ["a", "b"],
    });
    expect(typeof state.pendingDecision!.id).toBe("string");
    expect(answered).toEqual([]);
    expect(events).toContainEqual({
      kind: "decisionRequested",
      id: state.pendingDecision!.id,
      seat: "p1",
      decision: "fakePick",
    });
  });

  it("gives Priority to nobody while the decision is pending (335)", () => {
    const { state } = pending();
    expect(state.chain.priority).toBeNull();
  });

  it("rejects endTurn and activateRune with decision_pending", () => {
    const { state } = pending();
    expectRejected(state, { type: "endTurn", seat: "p1" }, "decision_pending");
    expectRejected(
      state,
      { type: "activateRune", seat: "p1", runeId: "c4", ability: "recycle" },
      "decision_pending",
    );
    expectRejected(state, { type: "passPriority", seat: "p2" }, "decision_pending");
  });

  it("stops the Tasks at the decision: the asking Cleanup queues another (322)", () => {
    const { state } = pending();
    expect(state.pendingTasks).toEqual([
      { kind: "cleanup", special: null, reasons: ["cleanupChanged"] },
    ]);
  });

  it("rejects asking twice at once (an engine bug)", () => {
    const { state } = pending();
    expect(() =>
      produce(state, (draft) => {
        requestDecision(draft, "p2", "fakePick", ["x", "y"], {
          defs: DEFS,
          events: [],
          rules: RULES,
        });
      }),
    ).toThrow(InternalEngineError);
  });

  it("rejects an unknown kind and an empty option list (engine bugs)", () => {
    const ctx = { defs: DEFS, events: [], rules: RULES };
    expect(() =>
      produce(makeState(), (draft) => {
        requestDecision(draft, "p1", "nope", ["a", "b"], ctx);
      }),
    ).toThrow(InternalEngineError);
    expect(() =>
      produce(makeState(), (draft) => {
        requestDecision(draft, "p1", "fakePick", [], ctx);
      }),
    ).toThrow(InternalEngineError);
  });
});

/* ---------------------------------------------------------------- */
/*  Answering (412)                                                 */
/* ---------------------------------------------------------------- */

describe("decide", () => {
  it("rejects an answer from the other seat (412) without changing the state", () => {
    const { state } = pending();
    expectRejected(state, decide(state, "p2", "a"), "not_your_decision");
    expect(answered).toEqual([]);
  });

  it("leaves the state untouched when the other seat answers", () => {
    const { state } = pending();
    const before = JSON.stringify(state);
    expectRejected(state, decide(state, "p2", "a"), "not_your_decision");
    expect(JSON.stringify(state)).toBe(before);
  });

  it("rejects an answer outside the options with invalid_intent", () => {
    const { state } = pending();
    const before = JSON.stringify(state);
    expectRejected(state, decide(state, "p1", "c"), "invalid_intent");
    expectRejected(state, decide(state, "p1", 7), "invalid_intent");
    expect(JSON.stringify(state)).toBe(before);
    expect(answered).toEqual([]);
  });

  it("rejects a decisionId that is not the pending one", () => {
    const { state } = pending();
    expectRejected(
      state,
      { type: "decide", seat: "p1", decisionId: "dc999", answer: "a" },
      "invalid_intent",
    );
  });

  it("rejects decide when nothing is pending", () => {
    expectRejected(
      makeState(),
      { type: "decide", seat: "p1", decisionId: "dc1", answer: "a" },
      "no_pending_decision",
    );
  });

  it("calls resume, clears the decision and lets the queued Tasks run again", () => {
    const { state, runs } = pending();
    const runsBefore = runs();
    const { state: next, events } = applyIntent(state, decide(state, "p1", "b"), DEFS, RULES);
    expect(answered).toEqual(["b"]);
    expect(next.players.p1.points).toBe(state.players.p1.points + 1);
    expect(next.pendingDecision).toBeNull();
    expect(next.pendingTasks).toEqual([]);
    expect(runs()).toBe(runsBefore + 1);
    expect(events).toContainEqual({
      kind: "decided",
      id: state.pendingDecision!.id,
      seat: "p1",
      decision: "fakePick",
    });
    expect(events).toContainEqual({ kind: "cleanup", special: null, reasons: ["cleanupChanged"] });
    // 312.2.a: with the Tasks done and no chain, the Turn Player has Priority again.
    expect(next.chain.priority).toBe("p1");
    expect(next.seq).toBe(state.seq + 1);
  });

  it("lets the game go on after the answer", () => {
    const { state } = pending();
    const { state: next } = applyIntent(state, decide(state, "p1", "a"), DEFS, RULES);
    expect(() => applyIntent(next, { type: "endTurn", seat: "p1" }, DEFS, RULES)).not.toThrow();
  });

  it("is a dry run under checkIntent", () => {
    const { state } = pending();
    expect(checkIntent(state, decide(state, "p1", "a"), DEFS, RULES)).toEqual({ ok: true });
    expect(answered).toEqual(["a"]);
    expect(state.pendingDecision).not.toBeNull();
  });
});

describe("requestDecision with one option", () => {
  it("resolves at once and no decision appears", () => {
    taskAsks("p2", ["only"]);
    const { state, events } = applyIntent(withRune(), EXHAUST, DEFS, RULES);
    expect(state.pendingDecision).toBeNull();
    expect(answered).toEqual(["only"]);
    expect(state.players.p2.points).toBe(1);
    expect(events.some((event) => event.kind === "decisionRequested")).toBe(false);
    expect(state.chain.priority).toBe("p1");
  });
});

describe("requestDecision edge cases", () => {
  it("rejects a repeated option (an engine bug: it would force a useless click)", () => {
    expect(() =>
      produce(makeState(), (draft) => {
        requestDecision(draft, "p1", "fakePick", ["a", "a"], {
          defs: DEFS,
          events: [],
          rules: RULES,
        });
      }),
    ).toThrow(InternalEngineError);
  });

  it("lets a kind name its sole answer when its options describe the choice", () => {
    const ctx = { defs: DEFS, events: [], rules: RULES };
    const split = produce(makeState(), (draft) => {
      requestDecision(draft, "p1", "fakeSplit", [3], ctx);
    });
    expect(split.pendingDecision).toMatchObject({ kind: "fakeSplit", options: [3] });
    const { state: next } = applyIntent(
      split,
      { type: "decide", seat: "p1", decisionId: split.pendingDecision!.id, answer: [1, 2] },
      DEFS,
      RULES,
    );
    expect(next.pendingDecision).toBeNull();
    expect(answered).toEqual(["1+2"]);

    const none = produce(makeState(), (draft) => {
      requestDecision(draft, "p1", "fakeSplit", [0], ctx);
    });
    expect(none.pendingDecision).toBeNull();
    expect(answered).toEqual(["1+2", "0+0"]);
  });

  it("pauses the turn walk on a decision of its Cleanups and resumes it once answered", () => {
    let asked = false;
    vi.spyOn(STEPS, "startCombat").mockImplementation((draft, ctx) => {
      if (draft.turn.phase === "main" || asked) return false;
      asked = true;
      requestDecision(draft, "p1", "fakePick", ["a", "b"], ctx);
      return false;
    });
    const { state } = applyIntent(makeState(), { type: "endTurn", seat: "p1" }, DEFS, RULES);
    expect(state.pendingDecision).toMatchObject({ seat: "p1", kind: "fakePick" });
    expect(state.turn).toMatchObject({ number: 1, turnPlayer: "p1" });
    expect(state.turn.phase).not.toBe("main");
    expect(state.chain.priority).toBeNull();

    const decision = state.pendingDecision!;
    const { state: next } = applyIntent(
      state,
      { type: "decide", seat: "p1", decisionId: decision.id, answer: "b" },
      DEFS,
      RULES,
    );
    expect(answered).toEqual(["b"]);
    expect(next.turn).toMatchObject({ number: 2, turnPlayer: "p2", phase: "main" });
    expect(next.turn.walk).toBeUndefined();
    expect(next.chain.priority).toBe("p2");
  });
});

describe("concede with a pending decision", () => {
  it("is still accepted (650) and leaves nothing to decide", () => {
    const { state } = pending();
    const { state: next } = applyIntent(state, { type: "concede", seat: "p2" }, DEFS, RULES);
    expect(next.status).toEqual({ kind: "finished", winner: "p1", reason: "concede" });
    expect(next.pendingDecision).toBeNull();
  });

  it("is accepted from the deciding seat too", () => {
    const { state } = pending();
    const { state: next } = applyIntent(state, { type: "concede", seat: "p1" }, DEFS, RULES);
    expect(next.status).toMatchObject({ kind: "finished", winner: "p2" });
  });
});

/* ---------------------------------------------------------------- */
/*  Projection                                                      */
/* ---------------------------------------------------------------- */

describe("projection of a pending decision", () => {
  it("shows the decision to both seats and the options only to the deciding seat", () => {
    const { state } = pending();
    const mine = projectState(state, "p1").pendingDecision;
    const theirs = projectState(state, "p2").pendingDecision;
    expect(mine).toMatchObject({ id: state.pendingDecision!.id, seat: "p1", kind: "fakePick" });
    expect(mine!.options).toEqual(["a", "b"]);
    expect(theirs).toMatchObject({ id: state.pendingDecision!.id, seat: "p1", kind: "fakePick" });
    // The other seat sees how many options there are, not which.
    expect(theirs!.options).toEqual([null, null]);
  });

  it("is null in both views when nothing is pending", () => {
    expect(projectState(makeState(), "p1").pendingDecision).toBeNull();
    expect(projectState(makeState(), "p2").pendingDecision).toBeNull();
  });
});

/* ---------------------------------------------------------------- */
/*  chooseBattlefield (323.11, 323.12, 463.1)                       */
/* ---------------------------------------------------------------- */

describe("chooseBattlefield", () => {
  const BF1 = id("c9");
  const BF2 = id("c99");

  function twoBattlefields(): GameState {
    return produce(withRune(), (draft) => {
      draft.cards[BF2] = {
        id: BF2,
        defId: "battlefield",
        owner: "p2",
        controller: "p2",
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.battlefields.push({
        card: BF2,
        owner: "p2",
        controller: null,
        contestedBy: null,
        units: [],
        gear: [],
        facedown: null,
        staged: { showdown: false, combat: false },
      });
    });
  }

  function asksBattlefield(options: string[]): void {
    let asked = false;
    vi.spyOn(STEPS, "startShowdown").mockImplementation((draft, ctx) => {
      if (asked) return false;
      asked = true;
      requestDecision(draft, draft.turn.turnPlayer, "chooseBattlefield", options, ctx, {
        purpose: "fakeShowdown",
      });
      return true;
    });
  }

  it("is built into the default rules", () => {
    expect(Object.hasOwn(DECISION_KINDS, "chooseBattlefield")).toBe(true);
    expect(DEFAULT_RULES.decisionKinds.chooseBattlefield).toBe(DECISION_KINDS.chooseBattlefield);
    expect(RULES.decisionKinds.chooseBattlefield).toBe(DECISION_KINDS.chooseBattlefield);
  });

  it("asks the Turn Player among battlefield ids and continues with the chosen one", () => {
    asksBattlefield([BF1, BF2]);
    const { state } = applyIntent(twoBattlefields(), EXHAUST, DEFS, RULES);
    expect(state.pendingDecision).toMatchObject({
      seat: "p1",
      kind: "chooseBattlefield",
      options: [BF1, BF2],
      resume: { purpose: "fakeShowdown" },
    });
    expectRejected(state, decide(state, "p1", "c5"), "invalid_intent");
    const { state: next } = applyIntent(state, decide(state, "p1", BF2), DEFS, RULES);
    expect(chosen).toEqual([BF2]);
    expect(next.pendingDecision).toBeNull();
  });

  it("picks the only battlefield on its own", () => {
    asksBattlefield([BF1]);
    const { state } = applyIntent(twoBattlefields(), EXHAUST, DEFS, RULES);
    expect(state.pendingDecision).toBeNull();
    expect(chosen).toEqual([BF1]);
  });

  it("is never shown to the other seat with its options", () => {
    asksBattlefield([BF1, BF2]);
    const { state } = applyIntent(twoBattlefields(), EXHAUST, DEFS, RULES);
    expect(projectState(state, "p2").pendingDecision!.options).toEqual([null, null]);
    expect(projectState(state, "p1").pendingDecision!.options).toEqual([BF1, BF2]);
    // The continuation data is engine-internal: neither seat sees it.
    expect(projectState(state, "p1").pendingDecision!.resume).toEqual({});
    expect(projectState(state, "p2").pendingDecision!.resume).toEqual({});
  });
});
