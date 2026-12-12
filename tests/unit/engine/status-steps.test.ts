import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  BUFF_COUNTER,
  buffProvider,
  cardInstanceId,
  DEFAULT_RULES,
  EFFECT_PROVIDERS,
  engineRules,
  getMight,
  InternalEngineError,
  keywordValue,
  killUnits,
  resolveMight,
  runSteps,
  runTasks,
  STEP_HANDLERS,
  xpOf,
  type CardDefinitionMap,
  type EngineRules,
  type ExecutorFrame,
  type GameEvent,
  type GameState,
  type RunResult,
  type Step,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

const id = cardInstanceId;
/** p1's 3-Might unit in base in `makeState`. */
const UNIT = id("c5");
/** p2's 3-Might unit in base. */
const ENEMY = id("c8");
/** p1's unit in hand: not on the board. */
const IN_HAND = id("c3");

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  // "While I have 4 or more :rb_might:, I have [Assault]." (a passive reading its own Might)
  proud: {
    ...BASE_DEFS.unit!,
    id: "proud",
    abilities: [
      {
        id: "proud",
        kind: "passive",
        condition: {
          kind: "count",
          filter: { self: true, might: { op: "gte", value: 4 } },
          compare: { op: "gte", value: 1 },
        },
        effects: [
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "assault" } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ],
  },
};

const FRAME: ExecutorFrame = {
  source: IN_HAND,
  controller: "p1",
  bindings: {},
  targets: {},
  modes: [],
};

const SELF_UNIT: ExecutorFrame = { ...FRAME, source: UNIT };

interface Ran {
  readonly state: GameState;
  readonly result: RunResult;
  readonly events: GameEvent[];
}

/** Run `steps` on `state` (a fresh `makeState` by default) with the default rules. */
function run(
  steps: readonly Step[],
  options: { state?: GameState; frame?: Partial<ExecutorFrame>; rules?: EngineRules } = {},
): Ran {
  let result: RunResult | undefined;
  const events: GameEvent[] = [];
  const state = produce(options.state ?? makeState(), (draft) => {
    result = runSteps(draft, { ...FRAME, ...options.frame }, steps, {
      defs: DEFS,
      rules: options.rules ?? DEFAULT_RULES,
      events,
    });
  });
  return { state, result: result!, events };
}

const kinds = (events: readonly GameEvent[]) => events.map((event) => event.kind);
const unit = { type: "unit" } as const;
const mine = { type: "unit", controller: "friendly" } as const;

/** p1 ends its turn: the Ending Phase expires "this turn" effects (317.2.c). */
function endTurn(state: GameState): GameState {
  return applyIntent(state, { type: "endTurn", seat: state.turn.turnPlayer }, DEFS).state;
}

describe("the status steps are built in", () => {
  it("every kind has a default handler", () => {
    for (const kind of [
      "exhaust",
      "ready",
      "stun",
      "buff",
      "addCounter",
      "removeCounter",
      "spendCounter",
      "gainXp",
      "spendXp",
      "channel",
      "giveMight",
      "grantKeyword",
      "double",
    ]) {
      expect(Object.hasOwn(STEP_HANDLERS, kind)).toBe(true);
    }
  });

  it("the Buff provider is built in: always on, before a card's own providers", () => {
    expect(EFFECT_PROVIDERS).toContain(buffProvider);
    expect(DEFAULT_RULES.effectProviders).toEqual(EFFECT_PROVIDERS);
    const extra = () => [];
    expect(engineRules({ effectProviders: [extra] }).effectProviders).toEqual([
      ...EFFECT_PROVIDERS,
      extra,
    ]);
  });
});

describe("exhaust and ready (415, 416)", () => {
  it("exhaust marks a ready object, emits an event and binds what changed", () => {
    const { state, events, result } = run([
      { kind: "exhaust", target: unit, bind: "spent" },
      { kind: "ready", target: { bound: "spent" } },
    ]);
    expect(kinds(events)).toEqual(["exhausted", "exhausted", "readied", "readied"]);
    expect(state.cards[UNIT]!.exhausted).toBe(false);
    expect(result.suspended).toBeUndefined();
  });

  it("an exhausted object is not exhausted again: no event (415.1.c)", () => {
    const first = run([{ kind: "exhaust", target: "self" }], { frame: SELF_UNIT });
    expect(first.state.cards[UNIT]!.exhausted).toBe(true);
    const again = run([{ kind: "exhaust", target: "self" }], {
      state: first.state,
      frame: SELF_UNIT,
    });
    expect(again.events).toEqual([]);
  });

  it("ready on a ready object does nothing (416.1.c)", () => {
    expect(run([{ kind: "ready", target: unit }]).events).toEqual([]);
  });

  it("objects off the board are not affected (415.1: on the board)", () => {
    const { state, events } = run([{ kind: "exhaust", target: "self" }]);
    expect(state.cards[IN_HAND]!.exhausted).toBe(false);
    expect(events).toEqual([]);
  });

  it("a status change marks a Cleanup (319.7)", () => {
    const { state } = run([{ kind: "exhaust", target: "self" }], { frame: SELF_UNIT });
    expect(state.pendingTasks).toEqual([
      expect.objectContaining({ kind: "cleanup", reasons: ["statusChange"] }),
    ]);
  });
});

describe("stun (424)", () => {
  it("stuns a unit and emits an event", () => {
    const { state, events } = run([{ kind: "stun", target: "self" }], { frame: SELF_UNIT });
    expect(state.cards[UNIT]!.stunned).toBe(true);
    expect(events).toEqual([{ kind: "stunned", unit: UNIT, by: "p1" }]);
  });

  it("stun on a unit already stunned emits no new event (424.1.a.1)", () => {
    const first = run([{ kind: "stun", target: "self" }], { frame: SELF_UNIT }).state;
    const again = run(
      [
        { kind: "stun", target: "self", bind: "stunned" },
        { kind: "ifYouDid", then: { kind: "gainXp", amount: 1 } },
      ],
      { state: first, frame: SELF_UNIT },
    );
    expect(again.events).toEqual([]);
    expect(again.state.cards[UNIT]!.stunned).toBe(true);
    expect(xpOf(again.state, "p1")).toBe(0);
  });

  it("a new object is not stunned (124)", () => {
    const stunned = run([{ kind: "stun", target: "self" }], { frame: SELF_UNIT }).state;
    const killed = produce(stunned, (draft) => {
      killUnits(draft, [UNIT], { cause: "instruction", attributedTo: null, rules: DEFAULT_RULES });
    });
    const trashed = killed.players.p1.trash[0]!;
    expect(killed.cards[trashed]!.stunned).toBeUndefined();
  });
});

describe("buff (427, 701–705)", () => {
  it("a unit without a Buff gets one; resolveMight adds +1 (703)", () => {
    const { state, events } = run([{ kind: "buff", target: "self" }], { frame: SELF_UNIT });
    expect(state.cards[UNIT]!.counters).toEqual({ [BUFF_COUNTER]: 1 });
    expect(events).toEqual([
      {
        kind: "countersChanged",
        card: UNIT,
        counter: BUFF_COUNTER,
        added: 1,
        spent: false,
        by: "p1",
      },
    ]);
    expect(resolveMight(state, DEFS, UNIT, DEFAULT_RULES.effectProviders)).toEqual({
      printed: 3,
      base: 3,
      effective: 4,
    });
  });

  it("a unit with a Buff gets no other (427.1.b.1): not done, no event", () => {
    const once = run([{ kind: "buff", target: "self" }], { frame: SELF_UNIT }).state;
    const twice = run([{ kind: "buff", target: "self", bind: "buffed" }], {
      state: once,
      frame: SELF_UNIT,
    });
    expect(twice.state.cards[UNIT]!.counters).toEqual({ [BUFF_COUNTER]: 1 });
    expect(twice.events).toEqual([]);
    expect(getMight(twice.state, DEFS, UNIT, DEFAULT_RULES.effectProviders)).toBe(4);
  });

  it("a passive that reads Might sees the Buff (703)", () => {
    const proud = produce(makeState(), (draft) => {
      draft.cards[UNIT]!.defId = "proud";
    });
    const providers = DEFAULT_RULES.effectProviders;
    expect(keywordValue(proud, DEFS, UNIT, "assault", providers)).toBe(0);
    const { state } = run([{ kind: "buff", target: "self" }], { state: proud, frame: SELF_UNIT });
    expect(keywordValue(state, DEFS, UNIT, "assault", providers)).toBe(1);
  });

  it("buffs every matching unit that has none", () => {
    const { state } = run([{ kind: "buff", target: unit }]);
    expect(state.cards[UNIT]!.counters).toEqual({ buff: 1 });
    expect(state.cards[ENEMY]!.counters).toEqual({ buff: 1 });
  });

  it("only units are buffed", () => {
    const { events } = run([{ kind: "buff", target: { type: "battlefield" } }]);
    expect(events).toEqual([]);
  });

  it("spending a Buff removes it and the +1 (702.2.b)", () => {
    const buffed = run([{ kind: "buff", target: "self" }], { frame: SELF_UNIT }).state;
    const spent = run([{ kind: "spendCounter", target: "self", counter: "buff", amount: 1 }], {
      state: buffed,
      frame: SELF_UNIT,
    });
    expect(spent.state.cards[UNIT]!.counters).toBeUndefined();
    expect(spent.events).toEqual([
      expect.objectContaining({ kind: "countersChanged", added: -1, spent: true }),
    ]);
    expect(getMight(spent.state, DEFS, UNIT, DEFAULT_RULES.effectProviders)).toBe(3);
  });

  it("losing a Buff can make damage lethal: it marks a Cleanup", () => {
    const buffed = run([{ kind: "buff", target: "self" }], { frame: SELF_UNIT }).state;
    const damaged = produce(buffed, (draft) => {
      draft.pendingTasks = [];
      draft.cards[UNIT]!.damage = 3;
    });
    const spent = run([{ kind: "removeCounter", target: "self", counter: "buff", amount: 1 }], {
      state: damaged,
      frame: SELF_UNIT,
    }).state;
    const after = produce(spent, (draft) => {
      runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
    });
    expect(after.players.p1.base).not.toContain(UNIT);
  });

  it("buff is placed with its own step, not addCounter", () => {
    expect(() =>
      run([{ kind: "addCounter", target: "self", counter: "buff", amount: 1 }], {
        frame: SELF_UNIT,
      }),
    ).toThrow(InternalEngineError);
  });
});

describe("counters (741–749)", () => {
  it("addCounter places counters; removeCounter takes up to the amount", () => {
    const { state, result } = run(
      [
        { kind: "addCounter", target: "self", counter: "charge", amount: 3 },
        { kind: "removeCounter", target: "self", counter: "charge", amount: 2 },
      ],
      { frame: SELF_UNIT },
    );
    expect(state.cards[UNIT]!.counters).toEqual({ charge: 1 });
    expect(result.events.map((e) => (e.kind === "countersChanged" ? e.added : 0))).toEqual([3, -2]);
    const all = run([{ kind: "removeCounter", target: "self", counter: "charge", amount: 5 }], {
      state,
      frame: SELF_UNIT,
    });
    expect(all.state.cards[UNIT]!.counters).toBeUndefined();
  });

  it("spendCounter is all or nothing (203.3) and needs the controller (745.2)", () => {
    const { state } = run([{ kind: "addCounter", target: unit, counter: "charge", amount: 2 }]);
    const tooMany = run(
      [
        { kind: "spendCounter", target: unit, counter: "charge", amount: 3 },
        { kind: "ifYouDid", then: { kind: "gainXp", amount: 1 } },
      ],
      { state },
    );
    // p1 controls only UNIT, with 2: the enemy's 2 cannot be spent.
    expect(tooMany.state.cards[UNIT]!.counters).toEqual({ charge: 2 });
    expect(tooMany.state.cards[ENEMY]!.counters).toEqual({ charge: 2 });
    expect(xpOf(tooMany.state, "p1")).toBe(0);
    const enough = run([{ kind: "spendCounter", target: unit, counter: "charge", amount: 2 }], {
      state,
    });
    expect(enough.state.cards[UNIT]!.counters).toBeUndefined();
    expect(enough.state.cards[ENEMY]!.counters).toEqual({ charge: 2 });
  });

  it("with no type, any counter can be spent (745.1.a)", () => {
    const { state } = run(
      [
        { kind: "addCounter", target: "self", counter: "charge", amount: 1 },
        { kind: "buff", target: "self" },
        { kind: "spendCounter", target: "self", amount: 2 },
      ],
      { frame: SELF_UNIT },
    );
    expect(state.cards[UNIT]!.counters).toBeUndefined();
  });

  it("counters move with a unit on the board", () => {
    const { state } = run(
      [
        { kind: "addCounter", target: "self", counter: "charge", amount: 2 },
        { kind: "buff", target: "self" },
      ],
      { frame: SELF_UNIT },
    );
    const moved = produce(state, (draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((card) => card !== UNIT);
      draft.battlefields[0]!.units.push(UNIT);
    });
    expect(moved.cards[UNIT]!.counters).toEqual({ charge: 2, buff: 1 });
    expect(getMight(moved, DEFS, UNIT, DEFAULT_RULES.effectProviders)).toBe(4);
  });

  it("counters and Buffs are gone when the unit goes to the trash (705, 748)", () => {
    const { state } = run(
      [
        { kind: "addCounter", target: "self", counter: "charge", amount: 2 },
        { kind: "buff", target: "self" },
      ],
      { frame: SELF_UNIT },
    );
    const killed = produce(state, (draft) => {
      killUnits(draft, [UNIT], { cause: "instruction", attributedTo: null, rules: DEFAULT_RULES });
    });
    const trashed = killed.players.p1.trash[0]!;
    expect(killed.cards[UNIT]).toBeUndefined();
    expect(killed.cards[trashed]!.defId).toBe("unit");
    expect(killed.cards[trashed]!.counters).toBeUndefined();
    expect(buffProvider(killed, DEFS)).toEqual([]);
  });
});

describe("XP (728–733)", () => {
  it("gainXp 2 then spendXp 3 cannot be done (203.3); with 3 it is", () => {
    const short = run([
      { kind: "gainXp", amount: 2 },
      { kind: "spendXp", amount: 3, bind: "paid" },
      { kind: "ifYouDid", then: { kind: "buff", target: mine } },
    ]);
    expect(xpOf(short.state, "p1")).toBe(2);
    expect(short.state.cards[UNIT]!.counters).toBeUndefined();

    const enough = run([
      { kind: "gainXp", amount: 3 },
      { kind: "spendXp", amount: 3 },
      { kind: "ifYouDid", then: { kind: "buff", target: mine } },
    ]);
    expect(xpOf(enough.state, "p1")).toBe(0);
    expect(enough.state.cards[UNIT]!.counters).toEqual({ buff: 1 });
    expect(kinds(enough.events).slice(0, 2)).toEqual(["xpChanged", "xpChanged"]);
  });

  it("as a cost inside an instruction: spendXp 3 with 2 XP cannot be paid (203.3); with 3 it is", () => {
    const pay: Step = {
      kind: "payToDo",
      cost: { spendXp: 3 },
      step: { kind: "buff", target: mine },
    };
    const short = run([{ kind: "gainXp", amount: 2 }, pay]);
    // Cannot pay: nothing is asked, nothing is done.
    expect(short.state.pendingDecision).toBeNull();
    expect(xpOf(short.state, "p1")).toBe(2);
    expect(short.state.cards[UNIT]!.counters).toBeUndefined();

    const enough = run([{ kind: "gainXp", amount: 3 }, pay]);
    const decision = enough.state.pendingDecision!;
    expect(decision.kind).toBe("yesNo");
    const paid = applyIntent(
      enough.state,
      { type: "decide", seat: "p1", decisionId: decision.id, answer: true },
      DEFS,
    ).state;
    expect(xpOf(paid, "p1")).toBe(0);
    expect(paid.cards[UNIT]!.counters).toEqual({ buff: 1 });
  });

  it("there is no limit (733), and the opponent can gain it", () => {
    const { state } = run([
      { kind: "gainXp", amount: 40 },
      { kind: "gainXp", amount: 2, player: "opponent" },
    ]);
    expect(xpOf(state, "p1")).toBe(40);
    expect(xpOf(state, "p2")).toBe(2);
  });

  it("binds the amount gained", () => {
    const { state } = run([
      { kind: "gainXp", amount: 2, bind: "gained" },
      { kind: "gainXp", amount: { bound: "gained" } },
    ]);
    expect(xpOf(state, "p1")).toBe(4);
  });
});

describe("channel (431)", () => {
  it("channels runes from the top of the Rune Deck, exhausted if asked", () => {
    const { state, events } = run([{ kind: "channel", amount: 2, exhausted: true, bind: "runes" }]);
    // makeState: p1 has one rune in its deck (431.3: as many as there are).
    const channeled = events.find((event) => event.kind === "runesChanneled");
    expect(channeled).toMatchObject({ seat: "p1" });
    const runes = channeled?.kind === "runesChanneled" ? channeled.runes : [];
    expect(runes).toHaveLength(1);
    expect(state.players.p1.base).toContain(runes[0]);
    expect(state.cards[runes[0]!]!.exhausted).toBe(true);
    expect(state.players.p1.runeDeck).toEqual([]);
  });

  it("with an empty Rune Deck nothing is done", () => {
    const { events } = run([{ kind: "channel", amount: 1, player: "opponent" }]);
    expect(events).toEqual([]);
  });
});

describe("giveMight and grantKeyword: effects with a duration (801.3.a.2)", () => {
  it("giveMight +2 thisTurn on a 3-Might unit is 5 until the end of the turn", () => {
    const { state } = run([{ kind: "giveMight", target: mine, amount: 2, duration: "thisTurn" }]);
    expect(state.effects).toEqual([
      expect.objectContaining({
        sourceId: IN_HAND,
        target: UNIT,
        layer: 4,
        op: { kind: "modifyMight", amount: 2 },
        duration: "thisTurn",
      }),
    ]);
    expect(resolveMight(state, DEFS, UNIT, DEFAULT_RULES.effectProviders).effective).toBe(5);
    const next = endTurn(state);
    expect(next.turn.turnPlayer).toBe("p2");
    expect(resolveMight(next, DEFS, UNIT, DEFAULT_RULES.effectProviders).effective).toBe(3);
  });

  it("giveMight takes a negative amount", () => {
    const { state } = run([{ kind: "giveMight", target: mine, amount: -2, duration: "thisTurn" }]);
    expect(getMight(state, DEFS, UNIT)).toBe(1);
  });

  it("grantKeyword Assault thisTurn raises keywordValue until the Ending Cleanup", () => {
    expect(keywordValue(makeState(), DEFS, UNIT, "assault")).toBe(0);
    const { state } = run([
      { kind: "grantKeyword", target: mine, keyword: "assault", value: 2, duration: "thisTurn" },
    ]);
    expect(state.effects[0]).toMatchObject({ layer: 3, duration: "thisTurn" });
    expect(keywordValue(state, DEFS, UNIT, "assault", DEFAULT_RULES.effectProviders)).toBe(2);
    const next = endTurn(state);
    expect(keywordValue(next, DEFS, UNIT, "assault", DEFAULT_RULES.effectProviders)).toBe(0);
  });

  it("grantKeyword with no duration lasts while the object is on the board (801.3.a.3)", () => {
    const { state } = run([{ kind: "grantKeyword", target: mine, keyword: "assault" }]);
    expect(state.effects[0]!.duration).toBe("permanent");
    const next = endTurn(state);
    expect(keywordValue(next, DEFS, UNIT, "assault")).toBe(1);
  });

  it("a duration a stored effect cannot end yet is an engine bug", () => {
    const step = {
      kind: "giveMight",
      target: mine,
      amount: 1,
      duration: "untilEndOfNextTurn",
    } as unknown as Step;
    expect(() => run([step])).toThrow(InternalEngineError);
  });

  it("nothing to affect: not done, no effect", () => {
    const { state, result } = run([
      { kind: "giveMight", target: { type: "gear" }, amount: 2, duration: "thisTurn" },
    ]);
    expect(state.effects).toEqual([]);
    expect(result.events).toEqual([]);
  });
});

describe("double (433)", () => {
  it("doubles the current Might as a fixed amount for the duration (433.1.a)", () => {
    const { state } = run([
      { kind: "buff", target: mine },
      { kind: "giveMight", target: mine, amount: 1, duration: "thisCombat" },
      { kind: "double", attribute: "might", target: mine, duration: "thisTurn" },
    ]);
    // 3 + 1 (Buff) + 1 = 5, doubled: +5 → 10.
    expect(getMight(state, DEFS, UNIT, DEFAULT_RULES.effectProviders)).toBe(10);
    const doubled = state.effects.find((effect) => effect.duration === "thisTurn")!;
    expect(doubled.snapshot).toBe(5);
    // The +1 this combat goes; the +5 stays (433.1.a example).
    const after = produce(state, (draft) => {
      draft.effects = draft.effects.filter((effect) => effect.duration !== "thisCombat");
    });
    expect(getMight(after, DEFS, UNIT, DEFAULT_RULES.effectProviders)).toBe(9);
  });

  it("a Might of 0 (or less, 143.2.c) adds nothing", () => {
    const { state, result } = run([
      { kind: "giveMight", target: mine, amount: -5, duration: "thisTurn" },
      { kind: "double", attribute: "might", target: mine, duration: "thisTurn", bind: "d" },
    ]);
    expect(state.effects).toHaveLength(1);
    expect(result.suspended).toBeUndefined();
    expect(getMight(state, DEFS, UNIT)).toBe(-2);
    // Not done: the `ifYouDid` after it does not run.
    const linked = run(
      [
        { kind: "giveMight", target: mine, amount: -5, duration: "thisTurn" },
        { kind: "double", attribute: "might", target: mine, duration: "thisTurn" },
        { kind: "ifYouDid", then: { kind: "gainXp", amount: 1 } },
      ],
      {},
    );
    expect(xpOf(linked.state, "p1")).toBe(0);
  });
});
