import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  chainItemId,
  costOfCard,
  engineRules,
  FREE_COSTS_ONLY,
  IllegalIntentError,
  payAppliedCost,
  totalCost,
  withKillSelfCosts,
  withPoolCosts,
  withXpCosts,
  type Ability,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type ChainItem,
  type ContinuousEffect,
  type Cost,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type Seat,
  type Step,
} from "@/lib/sim/engine";
import { effectOpSchema } from "@/lib/sim/scripts/schema";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Fixtures                                                        */
/* ---------------------------------------------------------------- */

const draw1 = { kind: "draw", amount: 1 } as Step;

function gear(id: string, abilities: readonly Ability[]): CardDefinition {
  return {
    id,
    name: id,
    type: "gear",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    abilities,
  };
}

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  /** A unit with [Deflect]. */
  deflector: { ...BASE_DEFS.unit!, id: "deflector", keywords: [{ id: "deflect" }] },
  /** "Exhaust an enemy unit." (costs [1]) */
  exhaustOne: {
    id: "exhaustOne",
    name: "exhaustOne",
    type: "spell",
    domains: ["fury"],
    energyCost: 1,
    powerCost: [],
    tags: [],
    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy" },
          count: { exact: 1 },
          bind: "t",
        },
        { kind: "exhaust", target: { bound: "t" } },
      ],
    } as unknown as Step,
  },
  /** A [3] unit: "I cost [2] less." */
  cheapUnit: {
    ...BASE_DEFS.unit!,
    id: "cheapUnit",
    energyCost: 3,
    powerCost: [],
    abilities: [
      {
        id: "cheaper",
        kind: "passive",
        effects: [
          { affects: "self", op: { kind: "modifyCost", energy: -2 }, duration: "permanent" },
        ],
      },
    ],
  },
  /** The same [3] unit, with no discount. */
  plainThree: { ...BASE_DEFS.unit!, id: "plainThree", energyCost: 3, powerCost: [] },
  // "Kill this: Draw 1."
  killGear: gear("killGear", [
    { id: "draw", kind: "activated", cost: { killSelf: true }, effect: draw1 },
  ]),
  // "Discard 1: Draw 1."
  discardGear: gear("discardGear", [
    { id: "draw", kind: "activated", cost: { discard: { count: 1 } }, effect: draw1 },
  ]),
};

const RULES = engineRules();

const item: ChainItem = {
  id: chainItemId("cost-test"),
  kind: "card",
  controller: "p1",
  sourceId: cardInstanceId("c3"),
  status: "pending",
  payload: { type: "playUnit" },
};

const effect = (
  op: ContinuousEffect["op"],
  timestamp = 0,
  target: ContinuousEffect["target"] = "p1",
) =>
  ({
    id: `effect:${timestamp}`,
    timestamp,
    sourceId: cardInstanceId("c5"),
    target,
    layer: null,
    duration: "thisTurn",
    op,
  }) satisfies ContinuousEffect;

const cost = (energy: number, power: Cost["power"] = []): Cost => ({ energy, power });

/** The total cost of `item` from `base`, with `effects`; only the Energy and Power. */
function priced(
  base: Cost,
  effects: readonly ContinuousEffect[],
  subject: ChainItem = item,
  state: GameState = makeState(),
  optionalPaid: readonly string[] = [],
): Cost {
  const { energy, power } = totalCost(state, subject, { baseCost: base, optionalPaid }, effects, {
    defs: DEFS,
  });
  return { energy, power };
}

type Zone = "hand" | "base" | "trash";

/** A game with no unit for p2, these cards added (fresh ids) and p1's pool. */
function setup(
  cards: readonly { defId: string; seat: Seat; zone: Zone }[],
  pool: { energy?: number; universal?: number } = {},
): { state: GameState; ids: CardInstanceId[] } {
  const ids: CardInstanceId[] = [];
  const state = produce(makeState(), (draft: Draft<GameState>) => {
    draft.victoryScore = 1_000_000;
    for (const id of draft.players.p2.base) delete draft.cards[id];
    draft.players.p2.base = [];
    draft.runePools.p1.energy = pool.energy ?? 0;
    draft.runePools.p1.universal = pool.universal ?? 0;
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

const run = (state: GameState, intent: IntentInput, rules: EngineRules = RULES) =>
  applyIntent(state, intent, DEFS, rules);

function rejection(
  state: GameState,
  intent: IntentInput,
  rules: EngineRules = RULES,
): IllegalIntentCode | null {
  try {
    run(state, intent, rules);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return null;
}

const resolveAll = (state: GameState) =>
  run(run(state, { type: "passPriority", seat: "p1" }).state, { type: "passPriority", seat: "p2" })
    .state;

const activate = (sourceId: CardInstanceId): IntentInput => ({
  type: "activateAbility",
  seat: "p1",
  sourceId,
  abilityId: "draw",
});

/* ---------------------------------------------------------------- */
/*  356.1–356.6: the steps, in order                                */
/* ---------------------------------------------------------------- */

describe("totalCost: the steps of 356 in order", () => {
  it("applies an increase before a discount: {5, [R]} +{1} and [2] less is {4, [R]} (356.3–356.4)", () => {
    // The discount comes first by timestamp; the step order still wins.
    expect(
      priced(cost(5, ["fury"]), [
        effect({ kind: "modifyCost", discount: { amount: 2 } }, 0),
        effect({ kind: "modifyCost", increase: { energy: 1 } }, 1),
      ]),
    ).toEqual(cost(4, ["fury"]));
  });

  it("never goes below 0: a discount of 3 on a cost of 2 is 0 (356.6)", () => {
    expect(priced(cost(2), [effect({ kind: "modifyCost", discount: { amount: 3 } })])).toEqual(
      cost(0),
    );
  });

  it('"for [3][C]" replaces the base, and a later discount reduces from 3 (356.1.a, 356.4)', () => {
    expect(
      priced(cost(5, ["fury"]), [
        effect({ kind: "modifyCost", discount: { amount: 2 } }, 0),
        effect({ kind: "modifyCost", replaceBase: { energy: 3, power: ["C"] } }, 1),
      ]),
    ).toEqual(cost(1, ["C"]));
  });

  it('"ignoring its cost" with a mandatory additional cost charges only the additional (356.1.b.3)', () => {
    expect(
      priced(cost(5, ["fury"]), [
        effect({ kind: "modifyCost", additional: { cost: { energy: 1 }, optional: false } }, 0),
        effect({ kind: "modifyCost", ignore: { all: true } }, 1),
      ]),
    ).toEqual(cost(1));
  });

  it('"ignoring its Energy cost" keeps the Power (356.1.b.2)', () => {
    expect(
      priced(cost(4, ["fury"]), [effect({ kind: "modifyCost", ignore: { energy: true } })]),
    ).toEqual(cost(0, ["fury"]));
  });

  it("an optional additional cost counts only when the player chose to pay it (356.2.b)", () => {
    const optional = effect({
      kind: "modifyCost",
      additional: { cost: { energy: 1, power: ["fury"] }, optional: true },
    });
    expect(priced(cost(2), [optional])).toEqual(cost(2));
    expect(priced(cost(2), [optional], item, makeState(), [optional.id])).toEqual(
      cost(3, ["fury"]),
    );
  });

  it("a discount can reduce an additional cost, to 0 (356.4.f)", () => {
    expect(
      priced(cost(0), [
        effect({ kind: "modifyCost", additional: { cost: { energy: 2 }, optional: false } }, 0),
        effect({ kind: "modifyCost", discount: { amount: 2 } }, 1),
      ]),
    ).toEqual(cost(0));
  });

  it("a discount of the Power removes the symbols hardest to pay first (356.4.c)", () => {
    expect(
      priced(cost(1, ["A", "fury", "C"]), [
        effect({ kind: "modifyCost", discount: { component: "power", amount: 2 } }),
      ]),
    ).toEqual(cost(1, ["A"]));
  });

  it('"ignoring any and all costs" sets the total to 0 after everything else (356.5.a)', () => {
    expect(
      priced(cost(3, ["fury"]), [
        effect({ kind: "modifyCost", setTotal: {} }, 0),
        effect({ kind: "modifyCost", increase: { energy: 2, power: ["calm"] } }, 1),
      ]),
    ).toEqual(cost(0));
  });

  it("reads the shorthand energy and power of modifyCost as a discount and increases", () => {
    expect(
      priced(cost(3), [
        effect({ kind: "modifyCost", energy: -2 }, 0),
        effect({ kind: "modifyCost", energy: 1, power: ["calm"] }, 1),
      ]),
    ).toEqual(cost(2, ["calm"]));
  });

  it("lists the modifiers it applied, with their rule and origin, in order", () => {
    const { modifiers } = totalCost(
      makeState(),
      item,
      { baseCost: cost(5, ["fury"]) },
      [
        effect({ kind: "modifyCost", discount: { amount: 2 } }, 0),
        effect({ kind: "modifyCost", increase: { energy: 1 } }, 1),
        effect({ kind: "modifyCost", discount: { amount: 1 } }, 2, "p2"),
      ],
      { defs: DEFS },
    );
    expect(
      modifiers.map(({ kind, rule, effectId, after }) => ({ kind, rule, effectId, after })),
    ).toEqual([
      { kind: "increase", rule: "356.3", effectId: "effect:1", after: cost(6, ["fury"]) },
      { kind: "discount", rule: "356.4.d", effectId: "effect:0", after: cost(4, ["fury"]) },
    ]);
    expect(modifiers[0]!.source).toBe("c5");
  });
});

/* ---------------------------------------------------------------- */
/*  356.4.e: minimums                                               */
/* ---------------------------------------------------------------- */

describe("discounts with a minimum (356.4.e)", () => {
  const limited = effect({ kind: "modifyCost", discount: { amount: 3, min: 1 } }, 1);
  const unlimited = effect({ kind: "modifyCost", discount: { amount: 2 } }, 0);

  it("a discount with a minimum of [1] does not take the cost below 1", () => {
    expect(priced(cost(2), [limited])).toEqual(cost(1));
    expect(priced(cost(1), [limited])).toEqual(cost(1));
    expect(priced(cost(0), [limited])).toEqual(cost(0));
  });

  it("another discount without a minimum does, whatever the timestamps", () => {
    expect(priced(cost(4), [unlimited, limited])).toEqual(cost(0));
    expect(
      priced(cost(4), [
        { ...unlimited, timestamp: 5 },
        { ...limited, timestamp: 0 },
      ]),
    ).toEqual(cost(0));
  });

  it("orders several minimums to give the lowest cost", () => {
    const high = effect({ kind: "modifyCost", discount: { amount: 3, min: 8 } }, 0);
    const low = effect({ kind: "modifyCost", discount: { amount: 3, min: 1 } }, 1);
    // 10 → 8 (high) → 5 (low); the other order stops at 7.
    expect(priced(cost(10), [low, high])).toEqual(cost(5));
  });
});

/* ---------------------------------------------------------------- */
/*  Which effects apply                                             */
/* ---------------------------------------------------------------- */

describe("the effects that apply to a play", () => {
  it("takes the card's own and its controller's modifiers, not the opponent's or another card's", () => {
    expect(
      priced(cost(5), [
        effect({ kind: "modifyCost", discount: { amount: 1 } }, 0, cardInstanceId("c3")),
        effect({ kind: "modifyCost", discount: { amount: 1 } }, 1, "p1"),
        effect({ kind: "modifyCost", discount: { amount: 1 } }, 2, "p2"),
        effect({ kind: "modifyCost", discount: { amount: 1 } }, 3, cardInstanceId("c5")),
      ]),
    ).toEqual(cost(3));
  });

  it("does not change an ability's cost (no script does yet)", () => {
    expect(
      priced(cost(2), [effect({ kind: "modifyCost", discount: { amount: 1 } })], {
        ...item,
        kind: "ability",
      }),
    ).toEqual(cost(2));
  });

  it('a passive "I cost [2] less" lets the card be played for [1] (the built-in cost hook)', () => {
    const { state, ids } = setup([{ defId: "cheapUnit", seat: "p1", zone: "hand" }], {
      energy: 1,
    });
    const played = run(state, { type: "playCard", seat: "p1", cardId: ids[0]! }).state;
    expect(played.runePools.p1.energy).toBe(0);
    expect(played.players.p1.hand).not.toContain(ids[0]);
    // Without the discount, [3] is more than the pool holds.
    const pricey = produce(state, (draft) => {
      draft.cards[ids[0]!]!.defId = "plainThree";
    });
    expect(rejection(pricey, { type: "playCard", seat: "p1", cardId: ids[0]! })).not.toBeNull();
  });
});

/* ---------------------------------------------------------------- */
/*  809.1.c: Deflect                                                */
/* ---------------------------------------------------------------- */

describe("Deflect (356.2.a.2, 809.1.c)", () => {
  const ability = (targets: Record<string, CardInstanceId[]>, controller: Seat = "p1") =>
    ({
      ...item,
      kind: "ability",
      controller,
      sourceId: cardInstanceId("c5"),
      frame: { source: cardInstanceId("c5"), controller, targets, bindings: {}, modes: [] },
    }) satisfies ChainItem;
  const deflectState = () =>
    produce(makeState(), (draft) => {
      draft.cards[cardInstanceId("c8")]!.defId = "deflector";
    });
  const enemy = cardInstanceId("c8");

  it("an opponent's ability choosing a unit with [Deflect] costs [A] more; choosing it twice, [A][A]", () => {
    expect(priced(cost(1), [], ability({ t: [enemy] }), deflectState())).toEqual(cost(1, ["A"]));
    expect(priced(cost(1), [], ability({ a: [enemy], b: [enemy] }), deflectState())).toEqual(
      cost(1, ["A", "A"]),
    );
  });

  it("its controller's own spells and abilities pay nothing more", () => {
    expect(priced(cost(1), [], ability({ t: [enemy] }, "p2"), deflectState())).toEqual(cost(1));
  });

  it("records the target as the modifier's origin", () => {
    const { modifiers } = totalCost(
      deflectState(),
      ability({ t: [enemy] }),
      { baseCost: cost(0) },
      [],
      { defs: DEFS },
    );
    expect(modifiers).toMatchObject([{ kind: "deflect", rule: "809.1.c", source: enemy }]);
  });

  it("an opponent's spell targeting it must pay +1 Power of any domain", () => {
    const { state, ids } = setup(
      [
        { defId: "exhaustOne", seat: "p1", zone: "hand" },
        { defId: "deflector", seat: "p2", zone: "base" },
      ],
      { energy: 1, universal: 1 },
    );
    const intent: IntentInput = { type: "playCard", seat: "p1", cardId: ids[0]! };
    const played = run(state, intent).state;
    expect(played.chain.items[0]!.frame?.targets).toEqual({ t: [ids[1]] });
    expect(played.runePools.p1).toMatchObject({ energy: 0, universal: 0 });

    const broke = produce(state, (draft) => {
      draft.runePools.p1.universal = 0;
    });
    expect(rejection(broke, intent)).not.toBeNull();
  });
});

/* ---------------------------------------------------------------- */
/*  Non-standard costs (356.7, 357.2, 203.3)                        */
/* ---------------------------------------------------------------- */

describe("non-standard costs of an ability", () => {
  it('"Kill this" kills the source as the cost, and the ability resolves', () => {
    const { state, ids } = setup([{ defId: "killGear", seat: "p1", zone: "base" }]);
    const hand = state.players.p1.hand.length;
    const activated = run(state, activate(ids[0]!)).state;
    expect(activated.players.p1.base).not.toContain(ids[0]);
    expect(activated.players.p1.trash).toHaveLength(1);
    expect(resolveAll(activated).players.p1.hand).toHaveLength(hand + 1);
  });

  it('"Kill this" cannot be paid when the source cannot die, so the ability cannot be played (203.3)', () => {
    const { state, ids } = setup([{ defId: "killGear", seat: "p1", zone: "base" }]);
    const undying = ids[0]!;
    const rules = engineRules({
      costPayer: withKillSelfCosts(
        withXpCosts(withPoolCosts(FREE_COSTS_ONLY)),
        (_state, id) => id !== undying,
      ),
    });
    expect(rejection(state, activate(undying), rules)).toBe("cannot_pay_cost");
  });

  it("a discard is chosen in step 2 and paid in step 4", () => {
    const { state, ids } = setup([
      { defId: "discardGear", seat: "p1", zone: "base" },
      { defId: "unit", seat: "p1", zone: "hand" },
    ]);
    const [source, extra] = ids as [CardInstanceId, CardInstanceId];
    const asked = run(state, activate(source)).state;
    expect(asked.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 1, max: 1 },
    });
    expect(asked.chain.items).toHaveLength(0);
    const { state: paid, events } = run(asked, {
      type: "decide",
      seat: "p1",
      decisionId: asked.pendingDecision!.id,
      answer: [extra],
    });
    expect(paid.players.p1.hand).not.toContain(extra);
    expect(paid.players.p1.trash).toHaveLength(1);
    expect(events.some((event: GameEvent) => event.kind === "discarded")).toBe(true);
    expect(paid.chain.items).toHaveLength(1);
  });

  it("a discard with no card to discard cannot be paid (203.3)", () => {
    const { state, ids } = setup([{ defId: "discardGear", seat: "p1", zone: "base" }]);
    const empty = produce(state, (draft) => {
      draft.players.p1.hand = [];
    });
    expect(rejection(empty, activate(ids[0]!))).toBe("cannot_pay_cost");
  });
});

/* ---------------------------------------------------------------- */
/*  204.4: applied costs                                            */
/* ---------------------------------------------------------------- */

describe("payAppliedCost (204.4)", () => {
  const pay = (state: GameState, energy: number) => {
    let paid = false;
    const events: GameEvent[] = [];
    const next = produce(state, (draft) => {
      paid = payAppliedCost(
        draft,
        "p1",
        { energy },
        {
          defs: DEFS,
          rules: RULES,
          events,
          source: null,
        },
      );
    });
    return { paid, next };
  };

  it("pays the cost with no chain (204.4.b)", () => {
    const { state } = setup([], { energy: 2 });
    const { paid, next } = pay(state, 1);
    expect(paid).toBe(true);
    expect(next.runePools.p1.energy).toBe(1);
    expect(next.chain.items).toHaveLength(0);
  });

  it("returns false and changes nothing when the cost cannot be paid (204.4.c)", () => {
    const { state } = setup([], { energy: 1 });
    const { paid, next } = pay(state, 2);
    expect(paid).toBe(false);
    expect(next).toBe(state);
  });
});

/* ---------------------------------------------------------------- */
/*  The script schema                                               */
/* ---------------------------------------------------------------- */

describe("modifyCost in the script schema", () => {
  it("accepts every modifier", () => {
    for (const op of [
      { kind: "modifyCost", replaceBase: { energy: 3, power: ["C"] } },
      { kind: "modifyCost", ignore: { energy: true } },
      { kind: "modifyCost", additional: { cost: { power: ["A"] }, optional: true } },
      { kind: "modifyCost", increase: { energy: 1 } },
      { kind: "modifyCost", discount: { component: "power", amount: 1, min: 0 } },
      {
        kind: "modifyCost",
        choosesSource: true,
        sourceType: "spell",
        discount: { component: "either", amount: 1 },
      },
      { kind: "modifyCost", setTotal: {} },
      { kind: "modifyCost", energy: -2 },
      {
        kind: "modifyCost",
        appliesTo: "activated",
        discount: { amount: { countOf: { type: "rune", controller: "friendly" } } },
      },
      {
        kind: "modifyCost",
        discount: { amount: { playedThisTurn: "you" }, min: 1 },
      },
      {
        kind: "modifyCost",
        discount: { amount: { highestMightOf: { type: "unit", controller: "friendly" } } },
      },
    ]) {
      expect(effectOpSchema.safeParse(op).success).toBe(true);
    }
  });

  it("costOfCard reads the printed Energy and Power cost (206)", () => {
    expect(costOfCard(cardInstanceId("c3"), makeState(), DEFS)).toEqual(cost(2, ["fury"]));
  });

  it("rejects an empty modifier and a discount that is not positive", () => {
    expect(effectOpSchema.safeParse({ kind: "modifyCost" }).success).toBe(false);
    expect(effectOpSchema.safeParse({ kind: "modifyCost", ignore: {} }).success).toBe(false);
    expect(effectOpSchema.safeParse({ kind: "modifyCost", discount: { amount: 0 } }).success).toBe(
      false,
    );
  });
});
