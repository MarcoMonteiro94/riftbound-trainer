import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  engineRules,
  IllegalIntentError,
  REFLEXIVE_ITEM,
  type CardDefinitionMap,
  type CardInstanceId,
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
/*  Fake steps and cards                                            */
/* ---------------------------------------------------------------- */

/** Appends `digit` to p1's points (12 means 1 then 2), so the order shows. */
interface TestCounterStep {
  readonly kind: "testCounter";
  readonly digit: number;
}

const testCounter: StepHandler<TestCounterStep> = {
  run: (draft, step) => {
    const p1 = draft.players.p1;
    p1.points = p1.points * 10 + step.digit;
    return { did: true };
  },
};

const counter = (digit: number): Step =>
  ({ kind: "testCounter", digit }) satisfies TestCounterStep as unknown as Step;
const seq = (...steps: Step[]): Step => ({ kind: "sequence", steps });

const ENEMY_UNIT: ObjectFilter = { type: "unit", controller: "enemy" };
const exhaustEnemy: Step = seq(
  { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "t" },
  { kind: "exhaust", target: { bound: "t" } },
);

const spellDef = (id: string, effect: Step) => ({
  id,
  name: id,
  type: "spell" as const,
  domains: ["fury" as const],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect,
});

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  /** "Deal… Do this: draw 1." (1, then a reflexive 2) */
  dealThenDraw: spellDef("dealThenDraw", seq(counter(1), { kind: "doThis", step: counter(2) })),
  /** "Do this 2 times: exhaust an enemy unit." */
  twiceExhaust: spellDef("twiceExhaust", { kind: "doThis", times: 2, step: exhaustEnemy }),
  /** "Then, do this: you may 2." */
  mayTwo: spellDef("mayTwo", seq(counter(1), { kind: "doThis", may: true, step: counter(2) })),
  /** "Choose one — 1; 2; 3." */
  chooseOne: spellDef("chooseOne", {
    kind: "chooseMode",
    count: 1,
    modes: [counter(1), counter(2), counter(3)],
  }),
  /** "Choose one — 1; exhaust an enemy unit." */
  chooseOneTargeted: spellDef("chooseOneTargeted", {
    kind: "chooseMode",
    count: 1,
    modes: [counter(1), exhaustEnemy],
  }),
  /** "Do two of the following: 1; 2; 3." */
  doTwo: spellDef("doTwo", {
    kind: "doModes",
    pick: 2,
    modes: [[counter(1)], [counter(2)], [counter(3)]],
  }),
  /** "Do two of the following (a mode may repeat): 1; 2." */
  doTwoRepeat: spellDef("doTwoRepeat", {
    kind: "doModes",
    pick: 2,
    repeat: true,
    modes: [[counter(1)], [counter(2)]],
  }),
  /** "Do up to one of the following: 1; 2." */
  doUpToOne: spellDef("doUpToOne", {
    kind: "doModes",
    pick: { upTo: 1 },
    modes: [[counter(1)], [counter(2)]],
  }),
  /** A unit with "When you play a card, choose one — 1; 2." */
  modalTrigger: {
    ...BASE_DEFS.unit!,
    id: "modalTrigger",
    abilities: [
      {
        id: "trig",
        kind: "triggered",
        trigger: { event: "cardPlayed", player: "you", filter: { self: false } },
        effect: { kind: "chooseMode", count: 1, modes: [counter(1), counter(2)] },
      },
    ],
  },
  /** A unit with "[E]: choose one — 1; 2." */
  modalActivated: {
    ...BASE_DEFS.unit!,
    id: "modalActivated",
    abilities: [
      {
        id: "act",
        kind: "activated",
        cost: { exhaustSelf: true },
        effect: { kind: "chooseMode", count: 1, modes: [counter(1), counter(2)] },
      },
    ],
  },
};

const RULES = engineRules({ stepHandlers: { testCounter: testCounter as StepHandler } });

type Zone = "hand" | "base";

/** makeState with no unit in p2's base, then these cards added. p1 holds Priority. */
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
const play = (state: GameState, cardId: CardInstanceId) =>
  run(state, { type: "playCard", seat: "p1", cardId }).state;
const pass = (state: GameState, seat: Seat) => run(state, { type: "passPriority", seat }).state;
const resolveNewest = (state: GameState) => pass(pass(state, "p1"), "p2");
const decide = (state: GameState, answer: unknown) =>
  run(state, {
    type: "decide",
    seat: state.pendingDecision!.seat,
    decisionId: state.pendingDecision!.id,
    answer,
  }).state;

function rejectedDecision(state: GameState, answer: unknown): IllegalIntentCode | null {
  try {
    decide(state, answer);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return null;
}

const points = (state: GameState) => state.players.p1.points;
const reflexiveItems = (state: GameState) =>
  state.chain.items.filter((item) => item.payload.type === REFLEXIVE_ITEM);

/** p1 plays `defId` from hand and both players pass: the spell resolves. */
function castAndResolve(defId: string, extra: { defId: string; seat: Seat; zone: Zone }[] = []) {
  const { state, ids } = setup([{ defId, seat: "p1", zone: "hand" }, ...extra]);
  return { state: resolveNewest(play(state, ids[0]!)), ids };
}

/* ---------------------------------------------------------------- */
/*  389.1: "Do this" creates a new item                             */
/* ---------------------------------------------------------------- */

describe('"Do this:" (388.1, 389.1)', () => {
  it("creates 1 new item on the chain as the spell resolves; it gets Priority and resolves later", () => {
    const { state } = castAndResolve("dealThenDraw");
    // The spell resolved (1) and left; the reflexive item waits, finalized.
    expect(points(state)).toBe(1);
    expect(state.resolving).toBe(false);
    expect(state.chain.items).toHaveLength(1);
    const [item] = reflexiveItems(state);
    expect(item).toMatchObject({
      kind: "ability",
      controller: "p1",
      status: "finalized",
      origin: "triggered",
    });
    expect(state.chain.priority).toBe("p1");
    // The spell went to the Trash as a new object (124); the item follows it.
    expect(state.players.p1.trash).toHaveLength(1);
    expect(item!.sourceId).toBe(state.players.p1.trash[0]);
    expect(item!.frame?.source).toBe(state.players.p1.trash[0]);

    const after = resolveNewest(state);
    expect(points(after)).toBe(12);
    expect(after.chain.items).toEqual([]);
  });

  it('"Do this 2 times" creates 2 items, each with its own target choice', () => {
    const { state, ids } = castAndResolve("twiceExhaust", [
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [, a, b] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
    // Both are on the chain (389.2); the oldest is finalized first and asks its target.
    expect(reflexiveItems(state)).toHaveLength(2);
    const first = state.pendingDecision!;
    expect(first).toMatchObject({ seat: "p1", kind: "chooseObjects" });
    expect([...first.options].sort()).toEqual([a, b].sort());

    const second = decide(state, [a]);
    expect(second.pendingDecision).toMatchObject({ seat: "p1", kind: "chooseObjects" });
    const settled = decide(second, [b]);
    const items = reflexiveItems(settled);
    expect(items.map((item) => item.status)).toEqual(["finalized", "finalized"]);
    expect(items.map((item) => item.frame?.targets.t)).toEqual([[a], [b]]);

    const done = resolveNewest(resolveNewest(settled));
    expect(done.cards[a]!.exhausted).toBe(true);
    expect(done.cards[b]!.exhausted).toBe(true);
    expect(done.chain.items).toEqual([]);
  });

  it('"you may" declined when it is finalized removes the item: nothing resolves (388.4)', () => {
    const { state } = castAndResolve("mayTwo");
    expect(state.pendingDecision).toMatchObject({ seat: "p1", kind: "yesNo" });
    const declined = decide(state, false);
    expect(declined.chain.items).toEqual([]);
    expect(declined.pendingDecision).toBeNull();
    expect(points(declined)).toBe(1);
    expect(declined.chain.priority).toBe("p1");
  });

  it('"you may" accepted finalizes the item, which resolves', () => {
    const { state } = castAndResolve("mayTwo");
    const accepted = decide(state, true);
    expect(reflexiveItems(accepted)).toHaveLength(1);
    expect(reflexiveItems(accepted)[0]!.status).toBe("finalized");
    expect(points(resolveNewest(accepted))).toBe(12);
  });
});

/* ---------------------------------------------------------------- */
/*  355.3: modes chosen in step 2                                   */
/* ---------------------------------------------------------------- */

describe("a spell with modes (355.3)", () => {
  it('"choose one" asks the mode while it is played, and only the chosen mode executes', () => {
    const { state, ids } = setup([{ defId: "chooseOne", seat: "p1", zone: "hand" }]);
    const asked = play(state, ids[0]!);
    expect(asked.pendingDecision).toMatchObject({
      seat: "p1",
      kind: "chooseMode",
      options: ["0", "1", "2"],
      params: { pick: 1 },
    });
    // Nothing is played until the choice is made (358.5).
    expect(asked.chain.items).toEqual([]);
    expect(asked.players.p1.hand).toContain(ids[0]);

    const chosen = decide(asked, ["1"]);
    expect(chosen.chain.items[0]!.frame?.modes).toEqual([1]);
    expect(points(resolveNewest(chosen))).toBe(2);
  });

  it("rejects two modes for choose one", () => {
    const { state, ids } = setup([{ defId: "chooseOne", seat: "p1", zone: "hand" }]);
    expect(rejectedDecision(play(state, ids[0]!), ["0", "1"])).not.toBeNull();
  });

  it("asks the chosen mode's targets after the mode", () => {
    const { state, ids } = setup([
      { defId: "chooseOneTargeted", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const [spell, a] = ids as [CardInstanceId, CardInstanceId];
    const target = decide(play(state, spell), ["1"]);
    expect(target.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(target.chain.items).toEqual([]);
    const played = decide(target, [a]);
    expect(played.chain.items[0]!.frame).toMatchObject({ modes: [1], targets: { t: [a] } });
    expect(resolveNewest(played).cards[a]!.exhausted).toBe(true);
  });

  it("the other mode asks no target", () => {
    const { state, ids } = setup([
      { defId: "chooseOneTargeted", seat: "p1", zone: "hand" },
      { defId: "unit", seat: "p2", zone: "base" },
      { defId: "unit", seat: "p2", zone: "base" },
    ]);
    const played = decide(play(state, ids[0]!), ["0"]);
    expect(played.pendingDecision).toBeNull();
    expect(points(resolveNewest(played))).toBe(1);
  });

  it("an activated ability chooses its mode while it is activated", () => {
    const { state, ids } = setup([{ defId: "modalActivated", seat: "p1", zone: "base" }]);
    const asked = run(state, {
      type: "activateAbility",
      seat: "p1",
      sourceId: ids[0]!,
      abilityId: "act",
    }).state;
    expect(asked.pendingDecision).toMatchObject({ kind: "chooseMode", options: ["0", "1"] });
    expect(asked.cards[ids[0]!]!.exhausted).toBe(false);
    const chosen = decide(asked, ["1"]);
    expect(chosen.cards[ids[0]!]!.exhausted).toBe(true);
    expect(points(resolveNewest(chosen))).toBe(2);
  });

  it("a triggered ability chooses its mode when it is finalized (402), after the spell resolves (420.4.a)", () => {
    const { state, ids } = setup([
      { defId: "modalTrigger", seat: "p1", zone: "base" },
      { defId: "dealThenDraw", seat: "p1", zone: "hand" },
    ]);
    const played = play(state, ids[1]!);
    // 420.4.a: no trigger on the play yet; the spell is finalized and waits to resolve.
    expect(played.pendingDecision).toBeNull();
    expect(played.chain.items.map((item) => item.status)).toEqual(["finalized"]);
    expect(played.pendingTriggers).toEqual([]);
    const resolved = resolveNewest(played);
    expect(resolved.players.p1.points).toBe(1);
    expect(resolved.pendingDecision).toMatchObject({ kind: "chooseMode", options: ["0", "1"] });
    const trigger = resolved.chain.items.at(-1)!;
    expect(trigger).toMatchObject({ origin: "triggered", status: "pending" });
    const chosen = decide(resolved, ["1"]);
    expect(chosen.chain.items.at(-1)).toMatchObject({ status: "finalized", frame: { modes: [1] } });
    // The spell resolved first (1); the trigger (2) and its reflexive 2 follow.
    const afterTrigger = resolveNewest(chosen);
    expect(afterTrigger.players.p1.points).toBe(12);
    expect(resolveNewest(afterTrigger).players.p1.points).toBe(122);
  });
});

/* ---------------------------------------------------------------- */
/*  388.1.b: "Do X of the following"                                */
/* ---------------------------------------------------------------- */

describe('"Do X of the following" (388.1.b, 389.2)', () => {
  it("asks the modes as it is executed and creates one item per mode, in written order", () => {
    const { state } = castAndResolve("doTwo");
    expect(state.resolving).toBe(true);
    expect(state.pendingDecision).toMatchObject({
      kind: "chooseMode",
      options: ["0", "1", "2"],
      params: { pick: 2 },
    });
    const chosen = decide(state, ["2", "0"]);
    expect(chosen.resolving).toBe(false);
    expect(reflexiveItems(chosen)).toHaveLength(2);
    // Written order: 1 then 3; the newest (3) resolves first.
    expect(points(resolveNewest(resolveNewest(chosen)))).toBe(31);
  });

  it("does not accept the same mode twice", () => {
    const { state } = castAndResolve("doTwo");
    expect(rejectedDecision(state, ["1", "1"])).not.toBeNull();
  });

  it("accepts the same mode twice when the script allows it", () => {
    const { state } = castAndResolve("doTwoRepeat");
    expect(state.pendingDecision).toMatchObject({ params: { pick: 2, repeat: true } });
    const chosen = decide(state, ["1", "1"]);
    expect(reflexiveItems(chosen)).toHaveLength(2);
    expect(points(resolveNewest(resolveNewest(chosen)))).toBe(22);
  });

  it('"up to one" may choose none: no item is created', () => {
    const { state } = castAndResolve("doUpToOne");
    expect(state.pendingDecision).toMatchObject({ params: { pick: 1, min: 0 } });
    const none = decide(state, []);
    expect(none.chain.items).toEqual([]);
    expect(none.resolving).toBe(false);
  });
});
