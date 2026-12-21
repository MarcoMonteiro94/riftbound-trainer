import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  engineRules,
  IllegalIntentError,
  locateCard,
  moveCard,
  objectsMatching,
  PLAY_ABILITY,
  pushPending,
  settleChain,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type ObjectFilter,
  type Seat,
  type Step,
  type StepHandler,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Fake cards                                                      */
/* ---------------------------------------------------------------- */

const ENEMY_UNIT: ObjectFilter = { type: "unit", controller: "enemy" };

const spellDef = (id: string, effect: Step, energyCost = 0) => ({
  id,
  name: id,
  type: "spell" as const,
  domains: ["fury" as const],
  energyCost,
  powerCost: [],
  tags: [],
  effect,
});

const seq = (...steps: object[]): Step => ({ kind: "sequence", steps }) as unknown as Step;

/** Records p1's points as 10 × (split of the first target) + (split of the second). */
interface TestSplitStep {
  readonly kind: "testSplit";
  readonly of: string;
}
const testSplit: StepHandler<TestSplitStep> = {
  run: (draft, step, env) => {
    const split = env.frame.splits?.[step.of] ?? {};
    const targets = env.frame.targets[step.of] ?? [];
    draft.players.p1.points = targets.reduce((acc, id) => acc * 10 + (split[id] ?? 0), 0);
    return { did: true };
  },
};

/** A resolution step that binds the first enemy unit in p2's base (`bind`). */
interface TestBindStep {
  readonly kind: "testBind";
}
const testBind: StepHandler<TestBindStep> = {
  run: (draft) => {
    const enemy = draft.players.p2.base[0];
    return enemy === undefined ? { did: false, value: [] } : { did: true, value: [enemy] };
  },
};

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  /** "Exhaust an enemy unit." (costs 1) */
  exhaustOne: spellDef(
    "exhaustOne",
    seq(
      { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "t" },
      { kind: "exhaust", target: { bound: "t" } },
    ),
    1,
  ),
  /** "Exhaust up to 2 enemy units." */
  exhaustUpTo2: spellDef(
    "exhaustUpTo2",
    seq(
      { kind: "choose", filter: ENEMY_UNIT, count: { upTo: 2 }, bind: "t" },
      { kind: "exhaust", target: { bound: "t" } },
    ),
  ),
  /** "Exhaust 2 enemy units." */
  exhaustTwo: spellDef(
    "exhaustTwo",
    seq(
      { kind: "choose", filter: ENEMY_UNIT, count: { exact: 2 }, bind: "t" },
      { kind: "exhaust", target: { bound: "t" } },
    ),
  ),
  /** "Exhaust all enemy units." (a criterion, not a choice) */
  exhaustAll: spellDef("exhaustAll", { kind: "exhaust", target: ENEMY_UNIT } as unknown as Step),
  /** "Split 3 among up to 2 enemy units." */
  split3: spellDef(
    "split3",
    seq(
      { kind: "split", filter: ENEMY_UNIT, total: 3, upTo: 2, bind: "t" },
      { kind: "testSplit", of: "t" },
    ),
  ),
  /** "Exhaust an enemy unit and a friendly unit." */
  enemyAndFriend: spellDef(
    "enemyAndFriend",
    seq(
      { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "a" },
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "b",
      },
      { kind: "exhaust", target: { bound: "a" } },
      { kind: "exhaust", target: { bound: "b" } },
    ),
  ),
  /** "Exhaust an enemy unit, then another enemy unit." */
  twoInTurn: spellDef(
    "twoInTurn",
    seq(
      { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "a" },
      {
        kind: "choose",
        filter: { ...ENEMY_UNIT, not: { in: { bound: "a" } } },
        count: { exact: 1 },
        bind: "b",
      },
      { kind: "exhaust", target: { bound: "a" } },
      { kind: "exhaust", target: { bound: "b" } },
    ),
  ),
  /** "Choose an enemy unit, then another, ready enemy unit." */
  thenReady: spellDef(
    "thenReady",
    seq(
      { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "a" },
      {
        kind: "choose",
        filter: { ...ENEMY_UNIT, exhausted: false, not: { in: { bound: "a" } } },
        count: { exact: 1 },
        bind: "b",
      },
    ),
  ),
  /** "Bind an enemy unit; if there is one, exhaust an enemy unit." */
  conditionalChoose: spellDef(
    "conditionalChoose",
    seq({ kind: "testBind", bind: "seen" } as unknown as Step, {
      kind: "if",
      condition: {
        kind: "count",
        filter: { type: "unit", in: { bound: "seen" } },
        compare: { op: "gte", value: 1 },
      },
      then: seq(
        { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "t" },
        { kind: "exhaust", target: { bound: "t" } },
      ),
    }),
  ),
  /** A unit with "[E]: exhaust an enemy unit." */
  actSource: {
    ...BASE_DEFS.unit!,
    id: "actSource",
    abilities: [
      {
        id: "act",
        kind: "activated",
        cost: { exhaustSelf: true },
        effect: seq(
          { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "t" },
          { kind: "exhaust", target: { bound: "t" } },
        ),
      },
    ],
  },
  /** A unit with a triggered ability "exhaust up to 1 enemy unit". */
  upToTrigSource: {
    ...BASE_DEFS.unit!,
    id: "upToTrigSource",
    abilities: [
      {
        id: "trig",
        kind: "triggered",
        trigger: { event: "cardPlayed" },
        effect: seq(
          { kind: "choose", filter: ENEMY_UNIT, count: { upTo: 1 }, bind: "t" },
          { kind: "exhaust", target: { bound: "t" } },
        ),
      },
    ],
  },
  /** A unit with a triggered ability "exhaust an enemy unit". */
  trigSource: {
    ...BASE_DEFS.unit!,
    id: "trigSource",
    abilities: [
      {
        id: "trig",
        kind: "triggered",
        trigger: { event: "cardPlayed" },
        effect: seq(
          { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "t" },
          { kind: "exhaust", target: { bound: "t" } },
        ),
      },
    ],
  },
};

const RULES = engineRules({
  stepHandlers: { testSplit: testSplit as StepHandler, testBind: testBind as StepHandler },
});

type Zone = "hand" | "base";

/**
 * makeState with no unit in p2's base, then these cards added (fresh ids, in
 * order). p1 holds Priority in its Main Phase.
 */
function setup(cards: readonly { defId: string; seat: Seat; zone: Zone }[]): {
  state: GameState;
  ids: CardInstanceId[];
} {
  const ids: CardInstanceId[] = [];
  const state = produce(makeState(), (draft: Draft<GameState>) => {
    draft.victoryScore = 1_000_000;
    for (const id of draft.players.p2.base) delete draft.cards[id];
    draft.players.p2.base = [];
    for (const c of cards) {
      const id = cardInstanceId(`c${draft.nextInstance}`);
      draft.nextInstance += 1;
      draft.cards[id] = {
        id,
        defId: c.defId,
        owner: c.seat,
        controller: c.seat,
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.players[c.seat][c.zone].push(id);
      ids.push(id);
    }
  });
  return { state, ids };
}

const run = (state: GameState, intent: IntentInput) => applyIntent(state, intent, DEFS, RULES);
const play = (state: GameState, cardId: CardInstanceId, extra: object = {}) =>
  run(state, { type: "playCard", seat: "p1", cardId, ...extra });
const pass = (state: GameState, seat: Seat) => run(state, { type: "passPriority", seat }).state;
const resolveAll = (state: GameState) => pass(pass(state, "p1"), "p2");
const decide = (state: GameState, answer: unknown) =>
  run(state, {
    type: "decide",
    seat: state.pendingDecision!.seat,
    decisionId: state.pendingDecision!.id,
    answer,
  });

function rejection(state: GameState, intent: IntentInput): IllegalIntentCode | null {
  try {
    run(state, intent);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return null;
}

const targetedEvents = (events: readonly GameEvent[]) =>
  events.filter((event) => event.kind === "targeted");

const untargetable = (draft: Draft<GameState>, target: CardInstanceId, source: CardInstanceId) => {
  draft.effects.push({
    id: `effect:${draft.nextTimestamp}`,
    timestamp: draft.nextTimestamp,
    sourceId: source,
    target,
    layer: null,
    op: { kind: "untargetable" },
    duration: "permanent",
  } as Draft<GameState>["effects"][number]);
  draft.nextTimestamp += 1;
};

/* ---------------------------------------------------------------- */
/*  355.8: no legal target, no play                                 */
/* ---------------------------------------------------------------- */

describe("a spell with no legal target (355.8, 358.5)", () => {
  it('"choose an enemy unit" with no enemy unit is rejected, and the runes stay ready', () => {
    const { state, ids } = setup([
      { defId: "exhaustOne", seat: "p1", zone: "hand" },
      { defId: "rune", seat: "p1", zone: "base" },
    ]);
    const [spell, rune] = ids as [CardInstanceId, CardInstanceId];
    const intent: IntentInput = {
      type: "playCard",
      seat: "p1",
      cardId: spell,
      payWith: [{ runeId: rune, ability: "exhaust" }],
    };
    expect(rejection(state, intent)).toBe("no_legal_targets");
    expect(state.cards[rune]!.exhausted).toBe(false);
    expect(state.players.p1.hand).toContain(spell);
  });
});

/* ---------------------------------------------------------------- */
/*  355.6–355.7: choosing, and the `targeted` event                 */
/* ---------------------------------------------------------------- */

describe("choosing an enemy unit (355.7, 383.4.b)", () => {
  function twoEnemies() {
    return setup([
      { defId: "exhaustOne", seat: "p1", zone: "hand" },
      { defId: "rune", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
  }
  const payWith = (rune: CardInstanceId) => ({ payWith: [{ runeId: rune, ability: "exhaust" }] });

  it("with 2 enemy units, asks a decision with exactly those 2 options, before anything happens", () => {
    const { state, ids } = twoEnemies();
    const [spell, rune, a, b] = ids as [CardInstanceId, ...CardInstanceId[]];
    const asked = play(state, spell, payWith(rune!));
    const decision = asked.state.pendingDecision!;
    expect(decision).toMatchObject({
      seat: "p1",
      kind: "chooseObjects",
      params: { min: 1, max: 1 },
    });
    expect([...decision.options].sort()).toEqual([a, b].sort());
    // Nothing is played until every choice is made (358.5).
    expect(asked.state.players.p1.hand).toContain(spell);
    expect(asked.state.chain.items).toEqual([]);
    expect(asked.state.cards[rune!]!.exhausted).toBe(false);
    expect(targetedEvents(asked.events)).toEqual([]);
  });

  it("after the choice, the item holds the target and `targeted` is emitted", () => {
    const { state, ids } = twoEnemies();
    const [spell, rune, , b] = ids as [CardInstanceId, ...CardInstanceId[]];
    const chosen = decide(play(state, spell, payWith(rune!)).state, [b]);
    const item = chosen.state.chain.items[0]!;
    expect(item.frame?.targets).toEqual({ t: [b] });
    expect(chosen.state.cards[rune!]!.exhausted).toBe(true);
    expect(targetedEvents(chosen.events)).toEqual([
      {
        kind: "targeted",
        seat: "p1",
        item: item.id,
        source: item.sourceId,
        sourceType: "spell",
        targets: [b],
        snapshot: [{ target: b, defId: "unit", owner: "p2", controller: "p2" }],
        sourceDefId: "exhaustOne",
      },
    ]);
    expect(chosen.events.some((event) => event.kind === "cardPlayed")).toBe(true);
    expect(chosen.state.chain.priority).toBe("p1");

    // It resolves on the chosen unit only.
    const resolved = resolveAll(chosen.state);
    expect(resolved.cards[b!]!.exhausted).toBe(true);
    expect(resolved.cards[ids[2]!]!.exhausted).toBe(false);
  });

  it("rejects an answer that is not one of the options", () => {
    const { state, ids } = twoEnemies();
    const asked = play(state, ids[0]!, payWith(ids[1]!)).state;
    expect(() => decide(asked, [ids[1]])).toThrow(IllegalIntentError);
    expect(() => decide(asked, [ids[2], ids[3]])).toThrow(IllegalIntentError);
  });

  it("with 1 enemy unit, chooses it with no decision, and `targeted` is emitted all the same", () => {
    const { state, ids } = setup([
      { defId: "exhaustOne", seat: "p1", zone: "hand" },
      { defId: "rune", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, rune, enemy] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const played = play(state, spell, payWith(rune));
    expect(played.state.pendingDecision).toBeNull();
    const item = played.state.chain.items[0]!;
    expect(item.frame?.targets).toEqual({ t: [enemy] });
    expect(targetedEvents(played.events)).toEqual([
      {
        kind: "targeted",
        seat: "p1",
        item: item.id,
        source: item.sourceId,
        sourceType: "spell",
        targets: [enemy],
        snapshot: [{ target: enemy, defId: "unit", owner: "p2", controller: "p2" }],
        sourceDefId: "exhaustOne",
      },
    ]);
    expect(played.events.some((event) => event.kind === "decisionRequested")).toBe(false);
  });

  it("a pending target choice survives a JSON round trip", () => {
    const { state, ids } = twoEnemies();
    const asked = play(state, ids[0]!, payWith(ids[1]!)).state;
    const saved = JSON.parse(JSON.stringify(asked)) as GameState;
    expect(decide(saved, [ids[2]]).state.chain.items[0]!.frame?.targets).toEqual({ t: [ids[2]] });
  });
});

/* ---------------------------------------------------------------- */
/*  359.3.e: revalidation at resolution                             */
/* ---------------------------------------------------------------- */

describe("a target that changed zones before the resolution (124, 359.3.e.4, 359.3.e.7)", () => {
  it("is illegal: the step on it is skipped, the spell resolves and goes to the Trash", () => {
    const { state, ids } = setup([
      { defId: "exhaustOne", seat: "p1", zone: "hand" },
      { defId: "rune", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, rune, enemy] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const played = play(state, spell, {
      payWith: [{ runeId: rune, ability: "exhaust" }],
    }).state;
    let newId: CardInstanceId | undefined;
    const bounced = produce(played, (draft) => {
      newId = moveCard(draft, enemy, { zone: "hand", seat: "p2" });
    });
    expect(newId).not.toBe(enemy);

    const p1 = run(bounced, { type: "passPriority", seat: "p1" }).state;
    const resolved = run(p1, { type: "passPriority", seat: "p2" });
    expect(resolved.events.some((event) => event.kind === "exhausted")).toBe(false);
    expect(resolved.state.cards[newId!]!.exhausted).toBe(false);
    expect(resolved.state.chain.items).toEqual([]);
    expect(resolved.state.resolving).toBe(false);
    const trash = resolved.state.players.p1.trash.map((id) => resolved.state.cards[id]!.defId);
    expect(trash).toEqual(["exhaustOne"]);
  });

  it("acts on the targets still legal when only some became illegal (359.3.e.8)", () => {
    const { state, ids } = setup([
      { defId: "exhaustUpTo2", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, a, b] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const chosen = decide(play(state, spell).state, [a, b]).state;
    const bounced = produce(chosen, (draft) => {
      moveCard(draft, a, { zone: "hand", seat: "p2" });
    });
    const resolved = resolveAll(bounced);
    expect(resolved.cards[b]!.exhausted).toBe(true);
  });

  it("a target that became untargetable is illegal at resolution (758.1)", () => {
    const { state, ids } = setup([
      { defId: "exhaustOne", seat: "p1", zone: "hand" },
      { defId: "rune", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, rune, enemy] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const played = play(state, spell, { payWith: [{ runeId: rune, ability: "exhaust" }] }).state;
    const shielded = produce(played, (draft) => untargetable(draft, enemy, enemy));
    const resolved = resolveAll(shielded);
    expect(resolved.cards[enemy]!.exhausted).toBe(false);
  });
});

/* ---------------------------------------------------------------- */
/*  Conditional choices inside an if (resolution-dependent)         */
/* ---------------------------------------------------------------- */

describe("a choose inside an if whose condition reads a resolution binding (#1176)", () => {
  it("is not asked while playing and is asked only when resolving, with no targeted event", () => {
    const { state, ids } = setup([
      { defId: "conditionalChoose", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, a, b] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const played = play(state, spell);
    expect(played.state.pendingDecision).toBeNull();
    expect(targetedEvents(played.events)).toEqual([]);
    expect(played.state.chain.items[0]!.frame?.targets ?? {}).toEqual({});
    const resolving = resolveAll(played.state);
    const decision = resolving.pendingDecision;
    expect(decision).toMatchObject({ kind: "chooseObjects" });
    expect([...decision!.options].sort()).toEqual([a, b].sort());
    expect(decision!.params).toMatchObject({ min: 1, max: 1 });
    expect(resolving.cards[a]!.exhausted).toBe(false);
    const resolved = decide(resolving, [b]).state;
    expect(resolved.pendingDecision).toBeNull();
    expect(resolved.cards[a]!.exhausted).toBe(false);
    expect(resolved.cards[b]!.exhausted).toBe(true);
    expect(resolved.players.p1.trash).toHaveLength(1);
  });

  it("asks nothing when the branch is not taken", () => {
    const { state, ids } = setup([
      { defId: "conditionalChoose", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell] = ids as [CardInstanceId];
    const noEnemy = produce(state, (draft) => {
      for (const id of draft.players.p2.base) delete draft.cards[id];
      draft.players.p2.base = [];
    });
    const played = play(noEnemy, spell);
    expect(played.state.pendingDecision).toBeNull();
    const resolved = resolveAll(played.state);
    expect(resolved.pendingDecision).toBeNull();
    expect(resolved.players.p1.trash).toHaveLength(1);
  });
});

/* ---------------------------------------------------------------- */
/*  355.13: "up to" and "any number"; exact counts                  */
/* ---------------------------------------------------------------- */

describe('"up to" and exact counts (355.13)', () => {
  function oneEnemy(defId: string) {
    return setup([
      { defId, seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
  }

  it('"up to 2" with 1 option asks for 0 or 1, and accepts 0', () => {
    const { state, ids } = oneEnemy("exhaustUpTo2");
    const asked = play(state, ids[0]!).state;
    expect(asked.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      options: [ids[1]],
      params: { min: 0, max: 1 },
    });
    const none = decide(asked, []);
    expect(none.state.chain.items[0]!.frame?.targets).toEqual({ t: [] });
    expect(targetedEvents(none.events)).toEqual([]);
    const resolved = resolveAll(none.state);
    expect(resolved.cards[ids[1]!]!.exhausted).toBe(false);
    expect(resolved.players.p1.trash).toHaveLength(1);
  });

  it('"up to 2" with 1 option accepts 1', () => {
    const { state, ids } = oneEnemy("exhaustUpTo2");
    const one = decide(play(state, ids[0]!).state, [ids[1]]);
    expect(one.state.chain.items[0]!.frame?.targets).toEqual({ t: [ids[1]] });
    expect(targetedEvents(one.events)).toHaveLength(1);
    expect(resolveAll(one.state).cards[ids[1]!]!.exhausted).toBe(true);
  });

  it('"up to 2" with no option is played with no target', () => {
    const { state, ids } = setup([{ defId: "exhaustUpTo2", seat: "p1", zone: "hand" }]);
    const played = play(state, ids[0]!);
    expect(played.state.pendingDecision).toBeNull();
    expect(played.state.chain.items[0]!.frame?.targets).toEqual({ t: [] });
  });

  it('"choose 2" with 1 option is rejected', () => {
    const { state, ids } = oneEnemy("exhaustTwo");
    expect(rejection(state, { type: "playCard", seat: "p1", cardId: ids[0]! })).toBe(
      "no_legal_targets",
    );
  });
});

/* ---------------------------------------------------------------- */
/*  756–758: untargetability                                        */
/* ---------------------------------------------------------------- */

describe("untargetable (756–758, 355.10.d)", () => {
  function shielded() {
    const { state, ids } = setup([
      { defId: "exhaustOne", seat: "p1", zone: "hand" },
      { defId: "rune", seat: "p1", zone: "base" },
      { defId: "exhaustAll", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [, , , hidden] = ids as CardInstanceId[];
    return { state: produce(state, (draft) => untargetable(draft, hidden!, hidden!)), ids };
  }

  it("is left out of the options: the only other unit is chosen with no decision", () => {
    const { state, ids } = shielded();
    const [spell, rune, , hidden, open] = ids as CardInstanceId[];
    const played = play(state, spell!, { payWith: [{ runeId: rune!, ability: "exhaust" }] });
    expect(played.state.pendingDecision).toBeNull();
    expect(played.state.chain.items[0]!.frame?.targets).toEqual({ t: [open] });
    expect(played.state.chain.items[0]!.frame?.targets.t).not.toContain(hidden);
  });

  it('is still affected by "all enemy units" (a criterion, not a choice)', () => {
    const { state, ids } = shielded();
    const [, , all, hidden, open] = ids as CardInstanceId[];
    const resolved = resolveAll(play(state, all!).state);
    expect(resolved.cards[hidden!]!.exhausted).toBe(true);
    expect(resolved.cards[open!]!.exhausted).toBe(true);
  });

  it("objectsMatching leaves it out only for target choices", () => {
    const { state, ids } = shielded();
    const [, , , hidden, open] = ids as CardInstanceId[];
    const ctx = { defs: DEFS, rules: RULES, source: null, controller: "p1" as Seat, bindings: {} };
    expect(objectsMatching(state, ENEMY_UNIT, ctx)).toEqual([hidden, open]);
    expect(objectsMatching(state, ENEMY_UNIT, ctx, { targeting: true })).toEqual([open]);
  });

  it('`by: "enemy"` does not stop its own controller from choosing it', () => {
    const { state, ids } = setup([{ defId: "unit", seat: "p1", zone: "base" }]);
    const mine = ids[0]!;
    const guarded = produce(state, (draft) => {
      untargetable(draft, mine, mine);
      draft.effects[0]!.op = { kind: "untargetable", by: "enemy" };
    });
    const filter: ObjectFilter = { type: "unit", self: false, in: undefined };
    const ctxOf = (controller: Seat) => ({
      defs: DEFS,
      rules: RULES,
      source: null,
      controller,
      bindings: {},
    });
    expect(objectsMatching(guarded, filter, ctxOf("p1"), { targeting: true })).toContain(mine);
    expect(objectsMatching(guarded, filter, ctxOf("p2"), { targeting: true })).not.toContain(mine);
  });
});

/* ---------------------------------------------------------------- */
/*  355.14: splitting                                               */
/* ---------------------------------------------------------------- */

describe("split 3 between 2 targets (355.14)", () => {
  function atResolution() {
    const { state, ids } = setup([
      { defId: "split3", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, a, b] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const asked = play(state, spell).state;
    // The targets are chosen when it is played (355.14.b), up to 2.
    expect(asked.pendingDecision).toMatchObject({ kind: "chooseObjects", params: { max: 2 } });
    const chosen = decide(asked, [a, b]);
    expect(targetedEvents(chosen.events)[0]).toMatchObject({ targets: [a, b] });
    const resolving = resolveAll(chosen.state);
    return { state: resolving, a, b };
  }

  it("asks the division only at resolution (355.14.e)", () => {
    const { state, a, b } = atResolution();
    expect(state.pendingDecision).toMatchObject({
      kind: "distribute",
      params: { total: 3, minEach: 1 },
    });
    expect([...state.pendingDecision!.options].sort()).toEqual([a, b].sort());
    expect(state.resolving).toBe(true);
  });

  it("accepts only at least 1 each, adding up to 3 (355.14.g)", () => {
    const { state, a, b } = atResolution();
    expect(() => decide(state, { [a]: 3 })).toThrow(IllegalIntentError);
    expect(() => decide(state, { [a]: 3, [b]: 0 })).toThrow(IllegalIntentError);
    expect(() => decide(state, { [a]: 1, [b]: 1 })).toThrow(IllegalIntentError);
    expect(() => decide(state, { [a]: 2, [b]: 2 })).toThrow(IllegalIntentError);
    const done = decide(state, { [a]: 2, [b]: 1 }).state;
    expect(done.players.p1.points).toBe(21);
    expect(done.chain.items).toEqual([]);
    expect(done.players.p1.trash).toHaveLength(1);
  });

  it("cannot choose more targets than the amount (355.14.c)", () => {
    const { state, ids } = setup([
      { defId: "split3", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const asked = play(state, ids[0]!).state;
    expect(() => decide(asked, ids.slice(1))).toThrow(IllegalIntentError);
  });
});

/* ---------------------------------------------------------------- */
/*  403.4: a triggered ability without a legal target               */
/* ---------------------------------------------------------------- */

describe("a triggered ability's targets (403.2–403.4)", () => {
  /** Puts p1's `trig` ability on the chain as a triggered item, then settles it. */
  function trigger(state: GameState, source: CardInstanceId, defId = "trigSource") {
    let events: GameEvent[] = [];
    const next = produce(state, (draft) => {
      pushPending(draft, {
        kind: "ability",
        controller: "p1",
        sourceId: source,
        payload: { type: PLAY_ABILITY, defId },
        abilityId: "trig",
        origin: "triggered",
        frame: { source, controller: "p1", bindings: {}, targets: {}, modes: [] },
      });
      events = settleChain(draft, { defs: DEFS, rules: RULES });
    });
    return { state: next, events };
  }

  it("with no legal target, leaves the chain with no counter event (403.4.a)", () => {
    const { state, ids } = setup([{ defId: "trigSource", seat: "p1", zone: "base" }]);
    const { state: after, events } = trigger(state, ids[0]!);
    expect(after.chain.items).toEqual([]);
    expect(after.chain.priority).toBe("p1");
    expect(events.map((event) => event.kind)).toContain("chainItemRemoved");
    expect(events.some((event) => /counter/i.test(event.kind))).toBe(false);
    expect(after.pendingDecision).toBeNull();
  });

  it("with 2 legal targets, waits Pending on the decision, then is Finalized with its target", () => {
    const { state, ids } = setup([
      { defId: "trigSource", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [source, a, b] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const { state: waiting } = trigger(state, source);
    expect(waiting.chain.items[0]!.status).toBe("pending");
    expect(waiting.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...waiting.pendingDecision!.options].sort()).toEqual([a, b].sort());
    expect(waiting.chain.priority).toBeNull();

    const chosen = decide(waiting, [a]);
    const item = chosen.state.chain.items[0]!;
    expect(item.status).toBe("finalized");
    expect(item.frame?.targets).toEqual({ t: [a] });
    expect(targetedEvents(chosen.events)).toEqual([
      {
        kind: "targeted",
        seat: "p1",
        item: item.id,
        source,
        sourceType: "ability",
        targets: [a],
        snapshot: [{ target: a, defId: "unit", owner: "p2", controller: "p2" }],
        sourceDefId: "trigSource",
      },
    ]);
    const resolved = resolveAll(chosen.state);
    expect(resolved.cards[a]!.exhausted).toBe(true);
    expect(resolved.cards[b]!.exhausted).toBe(false);
    expect(locateCard(resolved, source)).toMatchObject({ zone: "base" });
  });

  it('"up to 1" with no option is Finalized with no target and no decision', () => {
    const { state, ids } = setup([{ defId: "upToTrigSource", seat: "p1", zone: "base" }]);
    const { state: after, events } = trigger(state, ids[0]!, "upToTrigSource");
    expect(after.pendingDecision).toBeNull();
    expect(after.chain.items[0]).toMatchObject({
      status: "finalized",
      frame: { targets: { t: [] } },
    });
    expect(targetedEvents(events)).toEqual([]);
  });

  it("with 1 legal target, is Finalized at once and emits `targeted`", () => {
    const { state, ids } = setup([
      { defId: "trigSource", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const { state: after, events } = trigger(state, ids[0]!);
    expect(after.chain.items[0]!.status).toBe("finalized");
    expect(targetedEvents(events)).toHaveLength(1);
  });
});

/* ---------------------------------------------------------------- */
/*  Several targets                                                 */
/* ---------------------------------------------------------------- */

describe("several target choices (355.8)", () => {
  it("rejects the play before any question when a later choice has no option", () => {
    const { state, ids } = setup([
      { defId: "enemyAndFriend", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    // makeState's own p1 unit is the only friendly one: take it away.
    const noFriend = produce(state, (draft) => {
      for (const id of draft.players.p1.base) delete draft.cards[id];
      draft.players.p1.base = [];
    });
    expect(rejection(noFriend, { type: "playCard", seat: "p1", cardId: ids[0]! })).toBe(
      "no_legal_targets",
    );
  });

  it("asks each choice in turn, then plays with both", () => {
    const { state, ids } = setup([
      { defId: "enemyAndFriend", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, friend, a] = ids as CardInstanceId[];
    const first = play(state, spell!).state;
    expect(first.pendingDecision!.options).toHaveLength(2);
    const second = decide(first, [a]).state;
    expect(second.chain.items).toEqual([]);
    expect(second.pendingDecision!.options).toContain(friend);
    const played = decide(second, [friend]);
    expect(played.state.chain.items[0]!.frame?.targets).toEqual({ a: [a], b: [friend] });
    expect(targetedEvents(played.events)).toHaveLength(2);
  });

  it("a later target that reads an invalid earlier one still acts on what is left (359.3.e.8)", () => {
    const { state, ids } = setup([
      { defId: "twoInTurn", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, a, b] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const chosen = decide(play(state, spell).state, [a]).state;
    expect(chosen.chain.items[0]!.frame?.targets).toEqual({ a: [a], b: [b] });
    const bounced = produce(chosen, (draft) => {
      moveCard(draft, a, { zone: "hand", seat: "p2" });
    });
    const resolved = resolveAll(bounced);
    expect(resolved.cards[b]!.exhausted).toBe(true);
  });
});

describe("355.16: no choice that makes a later one impossible", () => {
  it("leaves out the option that would leave the next choice empty", () => {
    const { state, ids } = setup([
      { defId: "thenReady", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, tired, ready] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const tiredState = produce(state, (draft) => {
      draft.cards[tired]!.exhausted = true;
    });
    // Choosing the ready unit first would leave no ready unit for the second.
    const played = play(tiredState, spell);
    expect(played.state.pendingDecision).toBeNull();
    expect(played.state.chain.items[0]!.frame?.targets).toEqual({ a: [tired], b: [ready] });
  });
});

describe("an activated ability's targets (403.2–403.3)", () => {
  const activate = (state: GameState, sourceId: CardInstanceId) =>
    run(state, { type: "activateAbility", seat: "p1", sourceId, abilityId: "act" });

  it("cannot be activated with no legal target, and nothing is paid (403.3)", () => {
    const { state, ids } = setup([{ defId: "actSource", seat: "p1", zone: "base" }]);
    expect(
      rejection(state, {
        type: "activateAbility",
        seat: "p1",
        sourceId: ids[0]!,
        abilityId: "act",
      }),
    ).toBe("no_legal_targets");
  });

  it("asks among 2 targets before paying, then goes on the chain with the chosen one", () => {
    const { state, ids } = setup([
      { defId: "actSource", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [source, a, b] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    const asked = activate(state, source).state;
    expect([...asked.pendingDecision!.options].sort()).toEqual([a, b].sort());
    expect(asked.cards[source]!.exhausted).toBe(false);
    expect(asked.chain.items).toEqual([]);

    const chosen = decide(asked, [b]);
    expect(chosen.state.cards[source]!.exhausted).toBe(true);
    expect(chosen.state.chain.items[0]!.frame?.targets).toEqual({ t: [b] });
    expect(targetedEvents(chosen.events)).toHaveLength(1);
    expect(chosen.state.chain.priority).toBe("p1");
    const resolved = resolveAll(chosen.state);
    expect(resolved.cards[b]!.exhausted).toBe(true);
    expect(resolved.cards[a]!.exhausted).toBe(false);
  });
});
