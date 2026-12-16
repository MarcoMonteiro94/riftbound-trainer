import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  DEFAULT_RULES,
  engineRules,
  EXECUTOR_CONTINUATION,
  InternalEngineError,
  objectsMatching,
  runSteps,
  STEP_HANDLERS,
  RESOURCE_STEP_HANDLERS,
  CHAIN_STEP_HANDLERS,
  REFLEXIVE_STEP_HANDLERS,
  KEYWORD_STEP_HANDLERS,
  BOARD_STEP_HANDLERS,
  TURN_STEP_HANDLERS,
  GAME_STEP_HANDLERS,
  DELAYED_STEP_HANDLERS,
  STATUS_STEP_HANDLERS,
  TARGET_STEP_HANDLERS,
  TOKEN_STEP_HANDLERS,
  PLAY_CARD_FROM_STEP_HANDLERS,
  type CostPayer,
  type ExecutorFrame,
  type GameState,
  type ObjectFilter,
  type RunResult,
  type StepHandler,
  winGame,
  ZONE_STEP_HANDLERS,
  HIDDEN_STEP_HANDLERS,
  CHOOSE_NAME_HANDLER,
  type Step,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Two test steps, registered only here                            */
/* ---------------------------------------------------------------- */

/** Appends `digit` to the controller's points (12 means 1 then 2), so order shows. */
interface TestCounterStep {
  readonly kind: "testCounter";
  readonly digit?: number;
  readonly bind?: string;
}

/** Choose 1 object matching `filter` and exhaust it; impossible with no match. */
interface TestChooseStep {
  readonly kind: "testChoose";
  readonly filter: ObjectFilter;
  readonly bind?: string;
}

const testCounter: StepHandler<TestCounterStep> = {
  run: (draft, step, { frame }) => {
    const player = draft.players[frame.controller];
    player.points = player.points * 10 + (step.digit ?? 1);
    return { did: true, value: 1 };
  },
};

const testChoose: StepHandler<TestChooseStep> = {
  run: (draft, step, { evalCtx }) => ({
    ask: {
      kind: "chooseObjects",
      options: objectsMatching(draft as GameState, step.filter, evalCtx),
      min: 1,
      max: 1,
    },
  }),
  resume: (draft, _step, answer) => {
    const ids = answer as string[];
    for (const id of ids) draft.cards[cardInstanceId(id)]!.exhausted = true;
    return { did: ids.length > 0, value: ids.map(cardInstanceId) };
  },
};

const RULES = engineRules({
  stepHandlers: {
    testCounter: testCounter as StepHandler,
    testChoose: testChoose as StepHandler,
  },
});

/** A test step as a `Step` (they are not part of `StepKinds`). */
const act = (step: TestCounterStep | TestChooseStep | { kind: string }): Step =>
  step as unknown as Step;
const counter = (digit = 1, bind?: string): Step =>
  act({ kind: "testCounter", digit, ...(bind && { bind }) });
const choose = (filter: ObjectFilter, bind?: string): Step =>
  act({ kind: "testChoose", filter, ...(bind && { bind }) });

/** Units on the board: c5 (p1) and c8 (p2). No gear anywhere. */
const ANY_UNIT: ObjectFilter = { type: "unit" };
const NO_OBJECT: ObjectFilter = { type: "gear" };

const FRAME: ExecutorFrame = {
  source: cardInstanceId("c5"),
  controller: "p1",
  bindings: {},
  targets: {},
  modes: [],
};

function start(
  steps: readonly Step[],
  frame: Partial<ExecutorFrame> = {},
  rules = RULES,
): { state: GameState; result: RunResult } {
  let result: RunResult | undefined;
  const state = produce(makeState(), (draft) => {
    result = runSteps(draft, { ...FRAME, ...frame }, steps, { defs: DEFS, rules, events: [] });
  });
  return { state, result: result! };
}

function decide(state: GameState, answer: unknown, rules = RULES): GameState {
  const decision = state.pendingDecision!;
  return applyIntent(
    state,
    { type: "decide", seat: decision.seat, decisionId: decision.id, answer },
    DEFS,
    rules,
  ).state;
}

const points = (state: GameState) => state.players.p1.points;

/* ---------------------------------------------------------------- */

describe("the executor's rules", () => {
  it("are built in: the continuation and the action handlers of the step issues", () => {
    expect(Object.hasOwn(DEFAULT_RULES.decisionContinuations, EXECUTOR_CONTINUATION)).toBe(true);
    expect(DEFAULT_RULES.stepHandlers).toBe(STEP_HANDLERS);
    expect(Object.keys(STEP_HANDLERS)).toEqual([
      ...Object.keys(STATUS_STEP_HANDLERS),
      ...Object.keys(ZONE_STEP_HANDLERS),
      ...Object.keys(HIDDEN_STEP_HANDLERS),
      ...Object.keys(CHOOSE_NAME_HANDLER),
      ...Object.keys(TARGET_STEP_HANDLERS),
      ...Object.keys(RESOURCE_STEP_HANDLERS),
      ...Object.keys(CHAIN_STEP_HANDLERS),
      ...Object.keys(PLAY_CARD_FROM_STEP_HANDLERS),
      "attach",
      "detach",
      "weaponmaster",
      "copyRulesText",
      ...Object.keys(REFLEXIVE_STEP_HANDLERS),
      ...Object.keys(KEYWORD_STEP_HANDLERS),
      ...Object.keys(DELAYED_STEP_HANDLERS),
      ...Object.keys(TOKEN_STEP_HANDLERS),
      ...Object.keys(BOARD_STEP_HANDLERS),
      ...Object.keys(TURN_STEP_HANDLERS),
      ...Object.keys(GAME_STEP_HANDLERS),
    ]);
    expect(Object.hasOwn(DEFAULT_RULES.stepHandlers, "testCounter")).toBe(false);
  });

  it("cannot replace the executor's continuation", () => {
    expect(() =>
      engineRules({ decisionContinuations: { [EXECUTOR_CONTINUATION]: () => {} } }),
    ).toThrow(InternalEngineError);
  });
});

describe("sequence (135.2.b, 359.3.d)", () => {
  it("runs [testCounter, testCounter] twice, in order", () => {
    const { state, result } = start([counter(1), counter(2)]);
    expect(points(state)).toBe(12);
    expect(result.suspended).toBeUndefined();
    expect(state.pendingDecision).toBeNull();
  });

  it("runs nested sequences top to bottom", () => {
    const { state } = start([
      { kind: "sequence", steps: [counter(1), { kind: "sequence", steps: [counter(2)] }] },
      counter(3),
    ]);
    expect(points(state)).toBe(123);
  });
});

describe("unknown kinds", () => {
  it("an unregistered kind throws an internal error naming it", () => {
    expect(() => start([act({ kind: "mysteryStep" })])).toThrow(InternalEngineError);
    expect(() => start([act({ kind: "mysteryStep" })])).toThrow(/mysteryStep/);
  });

  it("the test kinds are not registered by default", () => {
    expect(() => start([counter()], {}, DEFAULT_RULES)).toThrow(/testCounter/);
  });
});

describe("may (383.3.a.3)", () => {
  const steps: Step[] = [{ kind: "may", step: counter(1) }, counter(2)];

  it("suspends with a yesNo for the controller, saving the frame", () => {
    const { state, result } = start(steps, { controller: "p2" });
    expect(result.suspended).toMatchObject({ seat: "p2", kind: "yesNo", options: [true, false] });
    expect(state.pendingDecision).toEqual(result.suspended);
    expect(state.pendingDecision!.resume).toMatchObject({ continuation: EXECUTOR_CONTINUATION });
    expect(state.players.p2.points).toBe(0);
  });

  it("decide(false) skips the block and runs what follows", () => {
    const { state } = start(steps);
    const after = decide(state, false);
    expect(points(after)).toBe(2);
    expect(after.pendingDecision).toBeNull();
  });

  it("decide(true) runs the block and what follows", () => {
    const { state } = start(steps);
    expect(points(decide(state, true))).toBe(12);
  });
});

describe("payToDo (204.3)", () => {
  const steps: Step[] = [{ kind: "payToDo", cost: { energy: 1 }, step: counter(1) }, counter(2)];

  it("with nothing to pay with, skips the 'do' without error and goes on", () => {
    const { state, result } = start(steps);
    expect(result.suspended).toBeUndefined();
    expect(points(state)).toBe(2);
  });

  it("when payable, asks; yes pays then does, no does neither", () => {
    const paid: string[] = [];
    const payer: CostPayer = {
      canPay: () => true,
      pay: (draft, cost, payer) => {
        paid.push(`${payer}:${cost.energy}`);
        draft.players[payer].points += 100;
      },
    };
    const rules = engineRules({
      stepHandlers: { testCounter: testCounter as StepHandler },
      costPayer: payer,
    });
    const { state, result } = start(steps, {}, rules);
    expect(result.suspended).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(points(decide(state, true, rules))).toBe(10012);
    expect(paid).toEqual(["p1:1"]);
    expect(points(decide(state, false, rules))).toBe(2);
    expect(paid).toEqual(["p1:1"]);
  });

  it("an empty cost is payable by default", () => {
    const { state } = start([{ kind: "payToDo", cost: {}, step: counter(1) }]);
    expect(points(decide(state, true))).toBe(1);
  });
});

describe("ifYouDid (359.3.e.14) and impossible steps (359.3.e.11)", () => {
  it("does not run after a step skipped for lack of a target", () => {
    const { state, result } = start([
      choose(NO_OBJECT),
      { kind: "ifYouDid", then: counter(1) },
      counter(2),
    ]);
    expect(result.suspended).toBeUndefined();
    expect(points(state)).toBe(2);
  });

  it("does not run after 'you may' whose step found no target", () => {
    const { state } = start([
      { kind: "may", step: choose(NO_OBJECT) },
      { kind: "ifYouDid", then: counter(1), else: counter(3) },
    ]);
    expect(points(decide(state, true))).toBe(3);
  });

  it("runs after a 'you may' that was done, and not after one declined", () => {
    const steps: Step[] = [
      { kind: "may", step: counter(1) },
      { kind: "ifYouDid", then: counter(2) },
    ];
    expect(points(decide(start(steps).state, true))).toBe(12);
    expect(points(decide(start(steps).state, false))).toBe(0);
  });

  it("runs after a payToDo that was paid, not after one that could not be", () => {
    const { state } = start([
      { kind: "payToDo", cost: { energy: 2 }, step: counter(1) },
      { kind: "ifYouDid", then: counter(2), else: counter(3) },
    ]);
    expect(points(state)).toBe(3);
  });

  it("an impossible step still binds its (empty) result", () => {
    const { state } = start([
      choose(NO_OBJECT, "picked"),
      { kind: "repeat", times: { bound: "picked" }, step: counter(1) },
      {
        kind: "if",
        condition: { kind: "bound", bound: "picked" },
        then: counter(7),
        else: counter(2),
      },
    ]);
    expect(points(state)).toBe(2);
  });
});

describe("bindings", () => {
  it("a step with bind records its result; { bound } reads it", () => {
    const { state } = start([
      choose(ANY_UNIT, "picked"),
      { kind: "repeat", times: { bound: "picked" }, step: counter(4) },
    ]);
    const after = decide(state, ["c8"]);
    expect(after.cards[cardInstanceId("c8")]!.exhausted).toBe(true);
    expect(points(after)).toBe(4);
  });

  it("targets in the frame are read like bindings", () => {
    const { state } = start([{ kind: "repeat", times: { bound: "foes" }, step: counter(1) }], {
      targets: { foes: [cardInstanceId("c8"), cardInstanceId("c7")] },
    });
    expect(points(state)).toBe(11);
  });

  it("with one legal answer the engine chooses and the effect runs on", () => {
    const { state, result } = start([
      choose({ type: "unit", controller: "friendly" }, "mine"),
      { kind: "ifYouDid", then: counter(5) },
    ]);
    expect(result.suspended).toBeUndefined();
    expect(state.cards[cardInstanceId("c5")]!.exhausted).toBe(true);
    expect(points(state)).toBe(5);
  });
});

describe("if", () => {
  it("runs then or else by the condition", () => {
    const yours = { kind: "turn", whose: "yours" } as const;
    expect(
      points(start([{ kind: "if", condition: yours, then: counter(1), else: counter(2) }]).state),
    ).toBe(1);
    expect(
      points(
        start([
          {
            kind: "if",
            condition: { kind: "not", condition: yours },
            then: counter(1),
            else: counter(2),
          },
        ]).state,
      ),
    ).toBe(2);
  });
});

describe("chooseMode (355.3)", () => {
  const step: Step = { kind: "chooseMode", count: 2, modes: [counter(1), counter(2), counter(3)] };

  it("runs the chosen modes from the frame, in printed order", () => {
    expect(points(start([step], { modes: [2, 0] }).state)).toBe(13);
  });

  it("chosen modes that do not fit the step are an engine bug", () => {
    expect(() => start([step], { modes: [1] })).toThrow(InternalEngineError);
    expect(() => start([step], { modes: [1, 1] })).toThrow(InternalEngineError);
    expect(() => start([step], { modes: [0, 3] })).toThrow(InternalEngineError);
  });
});

describe("repeat (820.1.d.1)", () => {
  const steps: Step[] = [
    { kind: "repeat", times: 3, step: { kind: "sequence", steps: [choose(ANY_UNIT), counter(1)] } },
    counter(9),
  ];

  it("runs N times", () => {
    expect(points(start([{ kind: "repeat", times: 3, step: counter(2) }]).state)).toBe(222);
  });

  it("a suspension in the middle resumes at the right iteration", () => {
    const { state } = start(steps);
    expect(points(state)).toBe(0);
    const frameStack = () => (state.pendingDecision!.resume.frame as { stack: unknown[] }).stack;
    expect(frameStack()).toContainEqual(
      expect.objectContaining({ at: "repeat", done: 1, times: 3 }),
    );

    const second = decide(state, ["c5"]);
    expect(points(second)).toBe(1);
    expect((second.pendingDecision!.resume.frame as { stack: unknown[] }).stack).toContainEqual(
      expect.objectContaining({ at: "repeat", done: 2, times: 3 }),
    );
    const third = decide(second, ["c8"]);
    expect(points(third)).toBe(11);
    const done = decide(third, ["c5"]);
    expect(points(done)).toBe(1119);
    expect(done.pendingDecision).toBeNull();
  });

  it("the suspended frame survives a JSON round trip and replays the same", () => {
    const first = decide(start(steps).state, ["c8"]);
    const copy = JSON.parse(JSON.stringify(first)) as GameState;
    expect(copy).toEqual(first);
    const finish = (state: GameState) => decide(decide(state, ["c5"]), ["c8"]);
    const fromOriginal = finish(first);
    const fromCopy = finish(copy);
    expect(fromCopy).toEqual(fromOriginal);
    expect(points(fromCopy)).toBe(1119);
  });
});

/* ---------------------------------------------------------------- */
/*  Review follow-ups                                               */
/* ---------------------------------------------------------------- */

/** Two questions in one step: choose a unit, then a number; the memo carries the unit. */
interface TestTwoStep {
  readonly kind: "testTwo";
}

const testTwo: StepHandler<TestTwoStep> = {
  run: () => ({
    ask: { kind: "chooseObjects", options: ["c5", "c8"], min: 1, max: 1 },
    memo: "unit",
  }),
  resume: (draft, _step, answer, _env, memo) => {
    if (memo === "unit") {
      return {
        ask: { kind: "chooseObjects", options: ["c5", "c8"], min: 1, max: 1 },
        memo: { first: (answer as string[])[0]! },
      };
    }
    const first = (memo as { first: string }).first;
    const second = (answer as string[])[0]!;
    draft.players.p1.points = Number(`${first.slice(1)}${second.slice(1)}`);
    return { did: true };
  },
};

/** Ends the game (196). */
const testWin: StepHandler = {
  run: (draft) => {
    winGame(draft, "p1", "victory");
    return { did: true };
  },
};

const MORE = engineRules({
  stepHandlers: {
    testCounter: testCounter as StepHandler,
    testChoose: testChoose as StepHandler,
    testTwo: testTwo as StepHandler,
    testWin,
  },
});

describe("executor details", () => {
  it("a handler that asks twice gets each answer with its memo", () => {
    const { state } = start([act({ kind: "testTwo" })], {}, MORE);
    const second = decide(state, ["c8"], MORE);
    expect(second.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(points(decide(second, ["c5"], MORE))).toBe(85);
  });

  it("nothing runs after the game ends", () => {
    const { state, result } = start(
      [act({ kind: "testWin" }), { kind: "may", step: counter(1) }, counter(2)],
      {},
      MORE,
    );
    expect(state.status.kind).toBe("finished");
    expect(state.pendingDecision).toBeNull();
    expect(result.suspended).toBeUndefined();
    expect(points(state)).toBe(0);
  });

  it("many answers the engine makes on its own do not grow the call stack", () => {
    const { state } = start([
      {
        kind: "repeat",
        times: 3000,
        step: choose({ type: "unit", controller: "friendly" }, "mine"),
      },
      { kind: "ifYouDid", then: counter(7) },
    ]);
    expect(points(state)).toBe(7);
  });

  it("a declined or empty 'you may' does not inherit an earlier step's result", () => {
    const steps: Step[] = [
      counter(1),
      { kind: "may", step: { kind: "sequence", steps: [] } },
      { kind: "ifYouDid", then: counter(2) },
    ];
    expect(points(decide(start(steps).state, true))).toBe(1);
  });

  it("payToDo binds what a payAny cost paid", () => {
    const rules = engineRules({
      stepHandlers: { testCounter: testCounter as StepHandler },
      costPayer: { canPay: () => true, pay: () => 2 },
    });
    const { state } = start(
      [
        {
          kind: "payToDo",
          cost: { payAny: { of: "energy", bind: "paid" } },
          step: { kind: "repeat", times: { bound: "paid" }, step: counter(3) },
        },
      ],
      {},
      rules,
    );
    expect(points(decide(state, true, rules))).toBe(33);
  });

  it("returns the events it produced, the decision request among them", () => {
    const { result } = start([{ kind: "may", step: counter(1) }]);
    expect(result.events).toEqual([
      expect.objectContaining({ kind: "decisionRequested", seat: "p1", decision: "yesNo" }),
    ]);
  });

  it("a malformed saved frame is an engine bug", () => {
    const { state } = start([{ kind: "may", step: counter(1) }]);
    const broken = produce(state, (draft) => {
      draft.pendingDecision!.resume = { continuation: EXECUTOR_CONTINUATION, frame: { stack: 3 } };
    });
    expect(() => decide(broken, true)).toThrow(InternalEngineError);
  });
});
