import { produce } from "immer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyIntent,
  askDecision,
  cardInstanceId,
  CLEANUP_STEPS,
  DECISION_KINDS,
  engineRules,
  FREE_NAME_FALLBACKS,
  IllegalIntentError,
  InternalEngineError,
  legalIntents,
  MAX_DECISION_CANDIDATES,
  projectState,
  resolveHandles,
  type CleanupStep,
  type DecisionContinuation,
  type DecisionRequest,
  type DecisionValue,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const id = cardInstanceId;

/* ---------------------------------------------------------------- */
/*  A fake DSL continuation and a fake Task that asks through it    */
/* ---------------------------------------------------------------- */

/** What the fake continuation received, in order. */
const resumed: { answer: DecisionValue; frame: DecisionValue }[] = [];

/**
 * Stands in for the DSL executor: records the answer and the frame, and
 * leaves a visible trace in the state (the deciding seat scores the frame's
 * `bonus`).
 */
const fakeExecutor: DecisionContinuation = (draft, answer, frame, { decision }) => {
  resumed.push({ answer, frame });
  const bonus = (frame as { bonus?: number }).bonus ?? 0;
  draft.players[decision.seat].points += bonus;
};

const RULES = engineRules({ decisionContinuations: { fakeExecutor } });

const STEPS = CLEANUP_STEPS as Record<keyof typeof CLEANUP_STEPS, CleanupStep>;

beforeEach(() => {
  resumed.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const FRAME = { step: 3, bonus: 1, locals: { source: "c3", chosen: [] } };

/** p1 with a ready rune on its Base and a second hand card (c30). */
function base(): GameState {
  return produce(makeState(), (draft) => {
    const rune = draft.players.p1.runeDeck.shift()!;
    draft.players.p1.base.push(rune);
    draft.cards[id("c30")] = { ...draft.cards[id("c3")]!, id: id("c30") };
    draft.players.p1.hand.push(id("c30"));
  });
}

const EXHAUST: IntentInput = { type: "activateRune", seat: "p1", runeId: "c4", ability: "exhaust" };

/** Make the next Cleanup ask `seat` for `request`, once, and return the state after it. */
function ask(request: DecisionRequest, seat: Seat = "p1", rules = RULES): GameState {
  let asked = false;
  vi.spyOn(STEPS, "startCombat").mockImplementation((draft, ctx) => {
    if (asked) return false;
    asked = true;
    askDecision(draft, seat, request, "fakeExecutor", FRAME, ctx);
    return true;
  });
  return applyIntent(base(), EXHAUST, DEFS, rules).state;
}

function decide(state: GameState, answer: unknown, seat: Seat = "p1"): IntentInput {
  return { type: "decide", seat, decisionId: state.pendingDecision!.id, answer };
}

function accepts(state: GameState, answer: unknown): boolean {
  try {
    applyIntent(state, decide(state, answer), DEFS, RULES);
    return true;
  } catch (error) {
    if (error instanceof IllegalIntentError && error.code === "invalid_intent") return false;
    throw error;
  }
}

/** Every `decide` that `legalIntents` offers is accepted. */
function offeredAnswers(state: GameState): unknown[] {
  return legalIntents(state, "p1", DEFS, RULES)
    .filter((intent) => intent.type === "decide")
    .map((intent) => (intent as { answer: unknown }).answer);
}

describe("the F3 decision kinds", () => {
  it("are built into DECISION_KINDS", () => {
    for (const kind of [
      "yesNo",
      "chooseObjects",
      "chooseMode",
      "orderItems",
      "chooseNumber",
      "distribute",
    ]) {
      expect(Object.hasOwn(DECISION_KINDS, kind)).toBe(true);
      expect(RULES.decisionKinds[kind]).toBe(DECISION_KINDS[kind]);
    }
  });

  it("cannot be replaced through engineRules", () => {
    expect(() => engineRules({ decisionKinds: { yesNo: DECISION_KINDS.yesNo! } })).toThrow(
      InternalEngineError,
    );
  });
});

/* ---------------------------------------------------------------- */
/*  chooseObjects (355.16–355.17, 403.4.b)                          */
/* ---------------------------------------------------------------- */

describe("chooseObjects", () => {
  const request: DecisionRequest = {
    kind: "chooseObjects",
    options: ["c3", "c30", "c1"],
    min: 1,
    max: 2,
  };

  it("keeps min and max as public params and the objects as options", () => {
    const state = ask(request);
    expect(state.pendingDecision).toMatchObject({
      seat: "p1",
      kind: "chooseObjects",
      options: ["c3", "c30", "c1"],
      params: { min: 1, max: 2 },
      resume: { continuation: "fakeExecutor", frame: FRAME },
    });
  });

  it("with min 1, max 2 rejects 0 or 3 objects and one outside the options", () => {
    const state = ask(request);
    expect(accepts(state, [])).toBe(false);
    expect(accepts(state, ["c3", "c30", "c1"])).toBe(false);
    expect(accepts(state, ["c3", "c99"])).toBe(false);
    expect(accepts(state, ["c99"])).toBe(false);
    expect(accepts(state, ["c3", "c3"])).toBe(false);
    expect(accepts(state, ["c30"])).toBe(true);
    expect(accepts(state, ["c3", "c1"])).toBe(true);
  });

  it("resumes the continuation with the answer and the saved frame", () => {
    const state = ask(request);
    const { state: next } = applyIntent(state, decide(state, ["c1", "c3"]), DEFS, RULES);
    expect(resumed).toEqual([{ answer: ["c1", "c3"], frame: FRAME }]);
    expect(next.pendingDecision).toBeNull();
    expect(next.players.p1.points).toBe(state.players.p1.points + 1);
  });

  it("chooses on its own when only one choice is legal", () => {
    const state = ask({ kind: "chooseObjects", options: ["c3"], min: 1, max: 2 });
    expect(state.pendingDecision).toBeNull();
    expect(resumed).toEqual([{ answer: ["c3"], frame: FRAME }]);
  });

  it("still asks with one option when choosing none is legal", () => {
    const state = ask({ kind: "chooseObjects", options: ["c3"], min: 0, max: 1 });
    expect(state.pendingDecision).not.toBeNull();
  });

  it("rejects a request with no legal answer as an engine bug", () => {
    expect(() => ask({ kind: "chooseObjects", options: ["c3"], min: 2, max: 2 })).toThrow(
      InternalEngineError,
    );
  });

  it("offers only accepted answers to legalIntents", () => {
    const state = ask(request);
    const offered = offeredAnswers(state);
    expect(offered).toHaveLength(6);
    for (const answer of offered) expect(accepts(state, answer)).toBe(true);
  });
});

/* ---------------------------------------------------------------- */
/*  distribute (355.14.e–355.14.h)                                  */
/* ---------------------------------------------------------------- */

describe("distribute", () => {
  const request: DecisionRequest = {
    kind: "distribute",
    total: 3,
    targets: ["a", "b"],
    minEach: 1,
  };

  it("with total 3 among a, b, minEach 1 accepts {a:2,b:1} and rejects {a:3,b:0} and {a:2,b:2}", () => {
    const state = ask(request);
    expect(state.pendingDecision!.params).toEqual({ total: 3, minEach: 1 });
    expect(accepts(state, { a: 2, b: 1 })).toBe(true);
    expect(accepts(state, { a: 3, b: 0 })).toBe(false);
    expect(accepts(state, { a: 2, b: 2 })).toBe(false);
    expect(accepts(state, { a: 3 })).toBe(false);
    expect(accepts(state, { a: 1, b: 1, c: 1 })).toBe(false);
  });

  it("splits on its own when nothing is left to choose", () => {
    ask({ kind: "distribute", total: 2, targets: ["a", "b"], minEach: 1 });
    expect(resumed).toEqual([{ answer: { a: 1, b: 1 }, frame: FRAME }]);
  });

  it("offers only accepted answers to legalIntents", () => {
    const state = ask(request);
    const offered = offeredAnswers(state);
    expect(offered.length).toBeGreaterThan(0);
    for (const answer of offered) expect(accepts(state, answer)).toBe(true);
  });
});

/* ---------------------------------------------------------------- */
/*  orderItems (383.3.d, 417.5.a, 437.1.a)                          */
/* ---------------------------------------------------------------- */

describe("orderItems", () => {
  const request: DecisionRequest = { kind: "orderItems", items: ["t1", "t2", "t3"] };

  it("accepts only exact permutations of the items", () => {
    const state = ask(request);
    expect(accepts(state, ["t3", "t1", "t2"])).toBe(true);
    expect(accepts(state, ["t1", "t2", "t3"])).toBe(true);
    expect(accepts(state, ["t1", "t2"])).toBe(false);
    expect(accepts(state, ["t1", "t2", "t3", "t1"])).toBe(false);
    expect(accepts(state, ["t1", "t1", "t2"])).toBe(false);
    expect(accepts(state, ["t1", "t2", "t4"])).toBe(false);
  });

  it("creates no decision for one item", () => {
    const state = ask({ kind: "orderItems", items: ["t1"] });
    expect(state.pendingDecision).toBeNull();
    expect(resumed).toEqual([{ answer: ["t1"], frame: FRAME }]);
  });

  it("offers every permutation to legalIntents", () => {
    const offered = offeredAnswers(ask(request));
    expect(offered).toHaveLength(6);
  });

  it("caps the candidates it offers", () => {
    const items = ["1", "2", "3", "4", "5", "6"];
    expect(offeredAnswers(ask({ kind: "orderItems", items }))).toHaveLength(
      MAX_DECISION_CANDIDATES,
    );
  });
});

/* ---------------------------------------------------------------- */
/*  yesNo (383.3.a, 403.1)                                          */
/* ---------------------------------------------------------------- */

describe("yesNo", () => {
  it("offers yes and no", () => {
    const state = ask({ kind: "yesNo", yesViable: true });
    expect(state.pendingDecision!.options).toEqual([true, false]);
    expect(accepts(state, true)).toBe(true);
    expect(accepts(state, false)).toBe(true);
    expect(accepts(state, "yes")).toBe(false);
  });

  it("shows the other seat two options whether or not yes is viable", () => {
    const viable = ask({ kind: "yesNo", yesViable: true });
    vi.restoreAllMocks();
    const notViable = ask({ kind: "yesNo", yesViable: false });
    expect(projectState(viable, "p2").pendingDecision!.options).toEqual([null, null]);
    expect(projectState(notViable, "p2").pendingDecision!.options).toEqual([null, null]);
    expect(projectState(notViable, "p1").pendingDecision!.options).toEqual([false]);
  });

  it("offers legalIntents only the viable answers", () => {
    expect(offeredAnswers(ask({ kind: "yesNo", yesViable: false }))).toEqual([false]);
  });

  it("always creates the decision, even when only no is viable", () => {
    const state = ask({ kind: "yesNo", yesViable: false });
    expect(state.pendingDecision).toMatchObject({ kind: "yesNo", options: [false] });
    expect(resumed).toEqual([]);
    expect(accepts(state, true)).toBe(false);
    const { state: next } = applyIntent(state, decide(state, false), DEFS, RULES);
    expect(next.pendingDecision).toBeNull();
    expect(resumed).toEqual([{ answer: false, frame: FRAME }]);
  });
});

/* ---------------------------------------------------------------- */
/*  chooseMode (355.3) and chooseNumber (204.3)                     */
/* ---------------------------------------------------------------- */

describe("chooseMode", () => {
  it("accepts exactly `pick` distinct modes", () => {
    const state = ask({ kind: "chooseMode", modes: ["deal", "draw", "heal"], pick: 2 });
    expect(state.pendingDecision!.params).toEqual({ pick: 2 });
    expect(accepts(state, ["deal", "heal"])).toBe(true);
    expect(accepts(state, ["deal"])).toBe(false);
    expect(accepts(state, ["deal", "deal"])).toBe(false);
    expect(accepts(state, ["deal", "burn"])).toBe(false);
    expect(offeredAnswers(state)).toHaveLength(3);
  });

  it("chooses on its own when there are as many modes as picks", () => {
    const state = ask({ kind: "chooseMode", modes: ["deal"], pick: 1 });
    expect(state.pendingDecision).toBeNull();
    expect(resumed).toEqual([{ answer: ["deal"], frame: FRAME }]);
  });

  it("with `min`, accepts from min to pick distinct modes (up to, 388.1.b)", () => {
    const state = ask({ kind: "chooseMode", modes: ["deal", "draw"], pick: 2, min: 0 });
    expect(state.pendingDecision!.params).toEqual({ pick: 2, min: 0 });
    expect(accepts(state, [])).toBe(true);
    expect(accepts(state, ["draw"])).toBe(true);
    expect(accepts(state, ["deal", "draw"])).toBe(true);
    expect(accepts(state, ["deal", "deal"])).toBe(false);
    expect(offeredAnswers(state)).toHaveLength(4);
  });

  it("with `repeat`, accepts a mode chosen twice and never chooses on its own", () => {
    const state = ask({ kind: "chooseMode", modes: ["deal", "draw"], pick: 2, repeat: true });
    expect(state.pendingDecision!.params).toEqual({ pick: 2, repeat: true });
    expect(accepts(state, ["deal", "deal"])).toBe(true);
    expect(accepts(state, ["deal", "draw"])).toBe(true);
    expect(accepts(state, ["deal"])).toBe(false);
    expect(offeredAnswers(state)).toEqual([
      ["deal", "deal"],
      ["deal", "draw"],
      ["draw", "draw"],
    ]);
  });
});

describe("chooseNumber", () => {
  it("accepts whole numbers from min to max", () => {
    const state = ask({ kind: "chooseNumber", min: 0, max: 3 });
    expect(state.pendingDecision!.options).toEqual([0, 1, 2, 3]);
    expect(state.pendingDecision!.params).toEqual({ min: 0, max: 3 });
    expect(accepts(state, 0)).toBe(true);
    expect(accepts(state, 3)).toBe(true);
    expect(accepts(state, 4)).toBe(false);
    expect(accepts(state, -1)).toBe(false);
    expect(accepts(state, 1.5)).toBe(false);
  });

  it("offers a capped sample of a wide range, with its maximum", () => {
    const state = ask({ kind: "chooseNumber", min: 0, max: 1000 });
    const offered = offeredAnswers(state);
    expect(offered).toHaveLength(MAX_DECISION_CANDIDATES);
    expect(offered).toContain(1000);
    for (const answer of offered.slice(-2)) expect(accepts(state, answer)).toBe(true);
  });

  it("chooses on its own when min equals max", () => {
    ask({ kind: "chooseNumber", min: 2, max: 2 });
    expect(resumed).toEqual([{ answer: 2, frame: FRAME }]);
  });
});

/* ---------------------------------------------------------------- */
/*  Privacy (128, 107.3.f)                                          */
/* ---------------------------------------------------------------- */

describe("projection of chooseObjects over the top of a deck", () => {
  it("lets only the deciding player see and answer the offered cards after serialization", () => {
    const state = ask({ kind: "chooseObjects", options: ["c1", "c2"], min: 1, max: 1 });
    const copy = JSON.parse(JSON.stringify(state)) as GameState;
    const own = projectState(copy, "p1");
    expect(own.pendingDecision!.options).toEqual(["c1", "c2"]);
    expect(own.cards[id("c1")]?.defId).toBe("unit");
    const opponent = projectState(copy, "p2");
    expect(opponent.pendingDecision!.options).toEqual([null, null]);
    expect(opponent.players.p1.mainDeck).toEqual(["?p1:mainDeck:0", "?p1:mainDeck:1"]);
    expect(JSON.stringify(opponent)).not.toMatch(/"c1"|"c2"|seenBy/);
    const intent = decide(copy, [own.pendingDecision!.options[0]]);
    expect(() => resolveHandles(copy, "p2", intent)).toThrow("Unknown card reference");
    const after = applyIntent(copy, resolveHandles(copy, "p1", intent), DEFS, RULES).state;
    expect(after.pendingDecision).toBeNull();
    expect(after.players.p1.points).toBe(1);
    expect(projectState(after, "p1").cards[id("c1")]?.defId).toBe("unit");
  });
  it("never reveals an opponent's hidden cards just by offering them", () => {
    const state = ask(
      { kind: "chooseObjects", options: ["c1", "c3", "c30"], min: 1, max: 1 },
      "p2",
    );
    for (const card of ["c1", "c3", "c30"]) expect(state.cards[id(card)]?.seenBy).toBeUndefined();
    const theirs = projectState(state, "p2");
    expect(JSON.stringify(theirs)).not.toMatch(/"c1"|"c3"|"c30"/);
    expect(projectState(state, "p1").pendingDecision!.options).toEqual([null, null, null]);
  });
});

describe("projection of a chooseObjects over hand cards", () => {
  const request: DecisionRequest = {
    kind: "chooseObjects",
    options: ["c3", "c30"],
    min: 1,
    max: 1,
  };

  it("shows the option ids to the deciding seat", () => {
    const state = ask(request);
    const mine = projectState(state, "p1").pendingDecision!;
    expect(mine.options).toEqual(["c3", "c30"]);
    expect(mine.params).toEqual({ min: 1, max: 1 });
  });

  it("shows the other seat the kind, who decides and how many options, but no ids", () => {
    const state = ask(request);
    const theirs = projectState(state, "p2").pendingDecision!;
    expect(theirs).toMatchObject({ kind: "chooseObjects", seat: "p1", params: { min: 1, max: 1 } });
    expect(theirs.options).toHaveLength(2);
    expect(theirs.options).toEqual([null, null]);
    expect(theirs.resume).toEqual({});
  });
});

/* ---------------------------------------------------------------- */
/*  chooseName with no options (#1372)                              */
/* ---------------------------------------------------------------- */

describe("chooseName with no options (#1372)", () => {
  it.each<[string, DecisionRequest, string]>([
    ["spell", { kind: "chooseName", among: "spell" }, FREE_NAME_FALLBACKS.spell],
    ["tag", { kind: "chooseName", among: "tag" }, FREE_NAME_FALLBACKS.tag],
    ["unspecified", { kind: "chooseName" }, FREE_NAME_FALLBACKS.spell],
  ])(
    "offers a fixed catalog fallback when no definition has a %s name",
    (_what, request, fallback) => {
      const state = ask(request);
      expect(state.pendingDecision).toMatchObject({ kind: "chooseName", options: [] });
      const answers = offeredAnswers(state);
      expect(answers).toEqual([fallback]);
      expect(accepts(state, fallback)).toBe(true);
    },
  );
});

/* ---------------------------------------------------------------- */
/*  Serializable continuation                                       */
/* ---------------------------------------------------------------- */

describe("a pending F3 decision", () => {
  it("survives a JSON round trip and resumes to the same result", () => {
    const state = ask({ kind: "chooseObjects", options: ["c3", "c30", "c1"], min: 1, max: 2 });
    const copy = JSON.parse(JSON.stringify(state)) as GameState;
    expect(copy).toEqual(state);

    const direct = applyIntent(state, decide(state, ["c30"]), DEFS, RULES);
    const fromCopy = applyIntent(copy, decide(copy, ["c30"]), DEFS, RULES);
    expect(fromCopy.state).toEqual(direct.state);
    expect(fromCopy.events).toEqual(direct.events);
    expect(resumed).toEqual([
      { answer: ["c30"], frame: FRAME },
      { answer: ["c30"], frame: FRAME },
    ]);
  });

  it("needs a registered continuation", () => {
    let error: unknown;
    vi.spyOn(STEPS, "startCombat").mockImplementation((draft, ctx) => {
      try {
        askDecision(draft, "p1", { kind: "yesNo", yesViable: true }, "missing", {}, ctx);
      } catch (caught) {
        error = caught;
      }
      return false;
    });
    applyIntent(base(), EXHAUST, DEFS, RULES);
    expect(error).toBeInstanceOf(InternalEngineError);
  });
});

/* ---------------------------------------------------------------- */
/*  Malformed requests are engine bugs                              */
/* ---------------------------------------------------------------- */

describe("a malformed request", () => {
  it.each<[string, DecisionRequest]>([
    [
      "chooseObjects with max < min",
      { kind: "chooseObjects", options: ["a", "b"], min: 2, max: 1 },
    ],
    ["chooseObjects with negative min", { kind: "chooseObjects", options: ["a"], min: -1, max: 1 }],
    ["chooseMode picking more than it has", { kind: "chooseMode", modes: ["a"], pick: 2 }],
    ["chooseMode picking none", { kind: "chooseMode", modes: ["a", "b"], pick: 0 }],
    ["chooseNumber with max < min", { kind: "chooseNumber", min: 3, max: 1 }],
    ["chooseNumber with a fractional bound", { kind: "chooseNumber", min: 0.5, max: 2 }],
    [
      "distribute with too little to give minEach",
      { kind: "distribute", total: 1, targets: ["a", "b"], minEach: 1 },
    ],
  ])("throws: %s", (_name, request) => {
    expect(() => ask(request)).toThrow(InternalEngineError);
  });
});

describe("the frame", () => {
  it("is copied when asked, so later changes to the caller's object do not reach it", () => {
    const frame = { bonus: 1, list: [1] };
    vi.spyOn(STEPS, "startCombat").mockImplementationOnce((draft, ctx) => {
      askDecision(draft, "p1", { kind: "yesNo", yesViable: true }, "fakeExecutor", frame, ctx);
      return true;
    });
    const { state } = applyIntent(base(), EXHAUST, DEFS, RULES);
    frame.list.push(2);
    expect(state.pendingDecision!.resume).toEqual({
      continuation: "fakeExecutor",
      frame: { bonus: 1, list: [1] },
    });
  });
});
