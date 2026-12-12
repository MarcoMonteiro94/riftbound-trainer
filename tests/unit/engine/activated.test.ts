import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  engineRules,
  IllegalIntentError,
  type Ability,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type CostHook,
  type CostPayer,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type Seat,
  type Step,
  type StepHandler,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Fake scripts                                                    */
/* ---------------------------------------------------------------- */

/** A stand-in for the Add step of the runes-and-Add issue: Adds energy to "you"'s pool. */
interface TestAddStep {
  readonly kind: "add";
  readonly energy: number;
}

const testAdd: StepHandler<TestAddStep> = {
  run: (draft, step, env) => {
    draft.runePools[env.frame.controller].energy += step.energy;
    return { did: true };
  },
};

const addStep = (energy: number): Step =>
  ({ kind: "add", energy }) satisfies TestAddStep as unknown as Step;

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
  // "[1], [E]: Draw 1."
  drawGear: gear("drawGear", [
    { id: "draw", kind: "activated", cost: { energy: 1, exhaustSelf: true }, effect: draw1 },
  ]),
  // "[Reaction][>] Draw 1."
  reactionGear: gear("reactionGear", [
    {
      id: "draw",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: draw1,
    },
  ]),
  // "[E]: Add [1]."
  addGear: gear("addGear", [
    { id: "add", kind: "activated", cost: { exhaustSelf: true }, effect: addStep(1) },
  ]),
  // "[Reaction][>] [E]: Add [1]."
  reactionAddGear: gear("reactionAddGear", [
    {
      id: "add",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: addStep(1),
    },
  ]),
  // "[1] or [C]: Draw 1."
  choiceGear: gear("choiceGear", [
    {
      id: "draw",
      kind: "activated",
      cost: { energy: 1 },
      alternativeCosts: [{ power: ["C"] }],
      effect: draw1,
    },
  ]),
  // "[E]: Draw 1. Use this ability only once each turn."
  onceGear: gear("onceGear", [
    {
      id: "draw",
      kind: "activated",
      cost: {},
      limit: { per: "turn", times: 1 },
      effect: draw1,
    },
  ]),
  // "Draw 1." working from the trash (366.1-style `zone`).
  trashGear: gear("trashGear", [
    { id: "draw", kind: "activated", zone: "trash", cost: {}, effect: draw1 },
  ]),
  // Ultrasoft Poro: "[E]: … Use this ability only while I'm at a battlefield." (377.2.b)
  poro: {
    ...BASE_DEFS.unit!,
    id: "poro",
    name: "Poro",
    abilities: [
      {
        id: "birds",
        kind: "activated",
        cost: { exhaustSelf: true },
        condition: { kind: "source", filter: { location: "battlefield" } },
        effect: draw1,
      },
    ],
  },
  // "[Action][>] [E]: Add [1]." and "[Action][>] [E]: Draw 1."
  actionAddGear: gear("actionAddGear", [
    {
      id: "add",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { exhaustSelf: true },
      effect: addStep(1),
    },
  ]),
  actionDrawGear: gear("actionDrawGear", [
    {
      id: "draw",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { exhaustSelf: true },
      effect: draw1,
    },
  ]),
  // "Pay any amount of Energy: draw that many." (payAny, through the cost payer)
  payAnyGear: gear("payAnyGear", [
    {
      id: "draw",
      kind: "activated",
      cost: { payAny: { of: "energy", bind: "paid" } },
      effect: { kind: "draw", amount: { bound: "paid" } } as Step,
    },
  ]),
  // "Kill this: Draw 1." The default cost payer cannot pay a kill yet.
  killGear: gear("killGear", [
    { id: "draw", kind: "activated", cost: { killSelf: true }, effect: draw1 },
  ]),
  plainSpell: {
    id: "plainSpell",
    name: "plainSpell",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
};

const RULES = engineRules({ stepHandlers: { add: testAdd as StepHandler } });

type Zone = "hand" | "base" | "trash";

/** A game where nobody wins on points, with these cards added (fresh ids, in order). */
function setup(cards: readonly { defId: string; seat: Seat; zone: Zone }[]): {
  state: GameState;
  ids: CardInstanceId[];
} {
  const ids: CardInstanceId[] = [];
  const state = produce(makeState(), (draft: Draft<GameState>) => {
    draft.victoryScore = 1_000_000;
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

function run(state: GameState, intent: IntentInput, rules: EngineRules = RULES) {
  return applyIntent(state, intent, DEFS, rules);
}
const apply = (state: GameState, intent: IntentInput) => run(state, intent).state;
const pass = (state: GameState, seat: Seat) => apply(state, { type: "passPriority", seat });
const activate = (
  state: GameState,
  seat: Seat,
  sourceId: CardInstanceId,
  abilityId = "draw",
  extra: object = {},
): IntentInput => ({ type: "activateAbility", seat, sourceId, abilityId, ...extra });

function rejection(state: GameState, intent: IntentInput): IllegalIntentCode | null {
  try {
    run(state, intent);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return null;
}

const withEnergy = (state: GameState, seat: Seat, energy: number) =>
  produce(state, (draft) => {
    draft.runePools[seat].energy = energy;
  });

/** p2's turn, Main Phase, Neutral Open: p2 holds Priority. */
const opponentsTurn = (state: GameState) =>
  produce(state, (draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });

/* ---------------------------------------------------------------- */
/*  "[1], [E]: Draw 1" on a ready gear                              */
/* ---------------------------------------------------------------- */

describe("activating an ability on a gear (377, 399–407)", () => {
  function ready() {
    const { state, ids } = setup([{ defId: "drawGear", seat: "p1", zone: "base" }]);
    return { state: withEnergy(state, "p1", 1), gearId: ids[0]! };
  }

  it("in the Main Phase, Open: pays [1], exhausts the gear, waits on the chain and draws after two passes", () => {
    const { state, gearId } = ready();
    const hand = state.players.p1.hand.length;
    const { state: activated, events } = run(state, activate(state, "p1", gearId));

    expect(activated.runePools.p1.energy).toBe(0);
    expect(activated.cards[gearId]!.exhausted).toBe(true);
    expect(activated.chain.items).toHaveLength(1);
    expect(activated.chain.items[0]).toMatchObject({
      kind: "ability",
      status: "finalized",
      controller: "p1",
      sourceId: gearId,
      abilityId: "draw",
    });
    expect(activated.chain.items[0]!.origin).toBeUndefined();
    expect(activated.chain.priority).toBe("p1");
    expect(activated.players.p1.hand).toHaveLength(hand);
    // 377.2.a: "using" it happens when it resolves, not now.
    expect(events.some((event) => event.kind === "abilityActivated")).toBe(false);

    const afterOne = pass(activated, "p1");
    expect(afterOne.chain.items).toHaveLength(1);
    expect(afterOne.players.p1.hand).toHaveLength(hand);

    const resolved = run(afterOne, { type: "passPriority", seat: "p2" });
    expect(resolved.state.chain.items).toEqual([]);
    expect(resolved.state.players.p1.hand).toHaveLength(hand + 1);
    expect(resolved.state.chain.priority).toBe("p1");
    expect(resolved.events).toContainEqual<GameEvent>({
      kind: "abilityActivated",
      seat: "p1",
      source: gearId,
      defId: "drawGear",
      abilityId: "draw",
      item: activated.chain.items[0]!.id,
    });
    // The gear stays on the board, exhausted (the ability has no card, 377.3.a.1).
    expect(resolved.state.players.p1.base).toContain(gearId);
    expect(resolved.state.cards[gearId]!.exhausted).toBe(true);
  });

  it("rejects activating it again while the gear is exhausted", () => {
    const { state, gearId } = ready();
    const done = pass(pass(apply(state, activate(state, "p1", gearId)), "p1"), "p2");
    expect(rejection(withEnergy(done, "p1", 1), activate(done, "p1", gearId))).toBe(
      "card_exhausted",
    );
  });

  it("rejects it on the opponent's turn (381.1)", () => {
    const { state, gearId } = ready();
    expect(rejection(opponentsTurn(state), activate(state, "p1", gearId))).toBe("invalid_timing");
  });

  it("rejects it without enough energy (405)", () => {
    const { state, gearId } = ready();
    expect(rejection(withEnergy(state, "p1", 0), activate(state, "p1", gearId))).toBe(
      "cannot_pay_cost",
    );
  });

  it("pays with rune Add abilities in `payWith` (405, 357.1.a)", () => {
    const { state, ids } = setup([
      { defId: "drawGear", seat: "p1", zone: "base" },
      { defId: "rune", seat: "p1", zone: "base" },
    ]);
    const activated = apply(
      state,
      activate(state, "p1", ids[0]!, "draw", {
        payWith: [{ runeId: ids[1]!, ability: "exhaust" }],
      }),
    );
    expect(activated.cards[ids[1]!]!.exhausted).toBe(true);
    expect(activated.cards[ids[0]!]!.exhausted).toBe(true);
    expect(activated.runePools.p1.energy).toBe(0);
    expect(activated.chain.items).toHaveLength(1);
  });

  it("rejects a seat that does not control the source (378)", () => {
    const { state, gearId } = ready();
    const p2Priority = produce(state, (draft) => {
      draft.chain.priority = "p2";
    });
    expect(rejection(p2Priority, activate(state, "p2", gearId))).toBe("not_controller");
  });

  it("rejects an unknown ability id and a card that is not on the board (380)", () => {
    const { state, ids } = setup([
      { defId: "drawGear", seat: "p1", zone: "base" },
      { defId: "drawGear", seat: "p1", zone: "hand" },
    ]);
    const funded = withEnergy(state, "p1", 1);
    expect(rejection(funded, activate(funded, "p1", ids[0]!, "nope"))).toBe("unknown_ability");
    expect(rejection(funded, activate(funded, "p1", ids[1]!))).toBe("unknown_ability");
    expect(rejection(funded, activate(funded, "p1", cardInstanceId("c999")))).toBe(
      "card_not_found",
    );
  });

  it("works off the board only where the ability says (`zone`)", () => {
    const { state, ids } = setup([
      { defId: "trashGear", seat: "p1", zone: "trash" },
      { defId: "trashGear", seat: "p1", zone: "base" },
    ]);
    expect(apply(state, activate(state, "p1", ids[0]!)).chain.items).toHaveLength(1);
    expect(rejection(state, activate(state, "p1", ids[1]!))).toBe("unknown_ability");
  });

  it("needs Priority (312.1)", () => {
    const { state, gearId } = ready();
    const noPriority = produce(state, (draft) => {
      draft.chain.priority = null;
    });
    expect(rejection(noPriority, activate(state, "p1", gearId))).toBe("no_priority");
  });

  it("respects a per-turn limit", () => {
    const { state, ids } = setup([{ defId: "onceGear", seat: "p1", zone: "base" }]);
    const once = pass(pass(apply(state, activate(state, "p1", ids[0]!)), "p1"), "p2");
    expect(rejection(once, activate(once, "p1", ids[0]!))).toBe("ability_limit_reached");
  });
});

/* ---------------------------------------------------------------- */
/*  Timing: [Reaction] (381, 813)                                   */
/* ---------------------------------------------------------------- */

describe("an ability with [Reaction] (381, 813)", () => {
  /** p1 plays a spell on its turn and passes: the chain is Closed and p2 has Priority. */
  function closedForP2() {
    const { state, ids } = setup([
      { defId: "plainSpell", seat: "p1", zone: "hand" },
      { defId: "reactionGear", seat: "p2", zone: "base" },
      { defId: "drawGear", seat: "p2", zone: "base" },
    ]);
    let s = apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! });
    s = pass(s, "p1");
    return { state: withEnergy(s, "p2", 1), reaction: ids[1]!, plain: ids[2]! };
  }

  it("can be activated in a Closed State with Priority, on the opponent's turn", () => {
    const { state, reaction } = closedForP2();
    expect(state.chain.priority).toBe("p2");
    const hand = state.players.p2.hand.length;
    const activated = apply(state, activate(state, "p2", reaction));
    expect(activated.chain.items.map((item) => item.kind)).toEqual(["card", "ability"]);
    expect(activated.chain.priority).toBe("p2");
    expect(activated.cards[reaction]!.exhausted).toBe(true);

    // The ability resolves first, then the spell.
    const resolved = pass(pass(activated, "p2"), "p1");
    expect(resolved.players.p2.hand).toHaveLength(hand + 1);
    expect(resolved.chain.items.map((item) => item.kind)).toEqual(["card"]);
  });

  it("an ability without it is rejected in the same state", () => {
    const { state, plain } = closedForP2();
    expect(rejection(state, activate(state, "p2", plain))).toBe("invalid_timing");
  });
});

/* ---------------------------------------------------------------- */
/*  Use conditions (377.2.b)                                        */
/* ---------------------------------------------------------------- */

describe("'use only while I'm at a battlefield' (377.2.b)", () => {
  it("is rejected with the source in its base, and allowed at a battlefield", () => {
    const { state, ids } = setup([{ defId: "poro", seat: "p1", zone: "base" }]);
    const poro = ids[0]!;
    expect(rejection(state, activate(state, "p1", poro, "birds"))).toBe("condition_not_met");

    const atBattlefield = produce(state, (draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== poro);
      draft.battlefields[0]!.units.push(poro);
    });
    const activated = apply(atBattlefield, activate(atBattlefield, "p1", poro, "birds"));
    expect(activated.chain.items).toHaveLength(1);
    expect(activated.cards[poro]!.exhausted).toBe(true);
  });
});

/* ---------------------------------------------------------------- */
/*  Add abilities (401.2, 430.2)                                    */
/* ---------------------------------------------------------------- */

describe("an '[E]: Add [1]' ability (401.2)", () => {
  it("resolves at once: no item stays on the chain and Priority does not change", () => {
    const { state, ids } = setup([{ defId: "addGear", seat: "p1", zone: "base" }]);
    const { state: added, events } = run(state, activate(state, "p1", ids[0]!, "add"));
    expect(added.runePools.p1.energy).toBe(1);
    expect(added.cards[ids[0]!]!.exhausted).toBe(true);
    expect(added.chain.items).toEqual([]);
    expect(added.chain.priority).toBe("p1");
    expect(added.resolving).toBe(false);
    expect(events.some((event) => event.kind === "abilityActivated")).toBe(true);
  });

  it("with [Reaction] on a Closed chain, keeps the holder's Priority and the passes", () => {
    const { state, ids } = setup([
      { defId: "plainSpell", seat: "p1", zone: "hand" },
      { defId: "reactionAddGear", seat: "p2", zone: "base" },
    ]);
    const closed = pass(apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! }), "p1");
    expect(closed.chain.priority).toBe("p2");
    expect(closed.chain.passes).toEqual(["p1"]);

    const added = apply(closed, activate(closed, "p2", ids[1]!, "add"));
    expect(added.runePools.p2.energy).toBe(1);
    expect(added.chain.items.map((item) => item.id)).toEqual(
      closed.chain.items.map((item) => item.id),
    );
    expect(added.chain.priority).toBe("p2");
    expect(added.chain.passes).toEqual(["p1"]);

    // p2 passing now resolves the spell: the Add did not restart the passes.
    expect(pass(added, "p2").chain.items).toEqual([]);
  });
});

/* ---------------------------------------------------------------- */
/*  Several Base Costs (204.1.b)                                    */
/* ---------------------------------------------------------------- */

describe("an ability with two Base Costs, '[1] or [C]' (204.1.b)", () => {
  function funded() {
    const { state, ids } = setup([{ defId: "choiceGear", seat: "p1", zone: "base" }]);
    const rich = produce(state, (draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    return { state: rich, gearId: ids[0]! };
  }

  it("costChoice 0 pays [1] and not [C]", () => {
    const { state, gearId } = funded();
    const s = apply(state, activate(state, "p1", gearId, "draw", { costChoice: 0 }));
    expect(s.runePools.p1.energy).toBe(0);
    expect(s.runePools.p1.power.fury).toBe(1);
  });

  it("costChoice 1 pays [C] and not [1]", () => {
    const { state, gearId } = funded();
    const s = apply(state, activate(state, "p1", gearId, "draw", { costChoice: 1 }));
    expect(s.runePools.p1.energy).toBe(1);
    expect(s.runePools.p1.power.fury).toBe(0);
  });

  it("rejects a missing or out-of-range choice", () => {
    const { state, gearId } = funded();
    expect(rejection(state, activate(state, "p1", gearId))).toBe("invalid_intent");
    expect(rejection(state, activate(state, "p1", gearId, "draw", { costChoice: 2 }))).toBe(
      "invalid_intent",
    );
  });
});

/* ---------------------------------------------------------------- */
/*  358.5: a rejected activation changes nothing                    */
/* ---------------------------------------------------------------- */

describe("a rejected activation (358.5)", () => {
  it("leaves the state exactly as it was, runes from payWith and [E] included", () => {
    const { state, ids } = setup([
      { defId: "drawGear", seat: "p1", zone: "base" },
      { defId: "rune", seat: "p1", zone: "base" },
    ]);
    // Paying recycles the rune and exhausts the gear for [E], then fails:
    // recycling Adds Power, not the [1] the cost asks for.
    const before = JSON.parse(JSON.stringify(state)) as GameState;
    const intent = activate(state, "p1", ids[0]!, "draw", {
      payWith: [{ runeId: ids[1]!, ability: "recycle" }],
    });
    expect(rejection(state, intent)).toBe("cannot_pay_cost");
    expect(() => run(state, intent)).toThrow(IllegalIntentError);
    expect(state).toEqual(before);
    // The same rune and gear still pay a legal activation afterwards.
    const legal = activate(state, "p1", ids[0]!, "draw", {
      payWith: [{ runeId: ids[1]!, ability: "exhaust" }],
    });
    expect(apply(state, legal).chain.items).toHaveLength(1);
  });

  it("changes nothing when the condition fails, nor on a timing rejection", () => {
    const { state, ids } = setup([{ defId: "poro", seat: "p1", zone: "base" }]);
    const before = JSON.parse(JSON.stringify(state)) as GameState;
    expect(rejection(state, activate(state, "p1", ids[0]!, "birds"))).toBe("condition_not_met");
    expect(rejection(opponentsTurn(state), activate(state, "p1", ids[0]!, "birds"))).toBe(
      "invalid_timing",
    );
    expect(state).toEqual(before);
  });
});

/* ---------------------------------------------------------------- */
/*  In a Showdown (346.1, 347.2.a, 430.2)                           */
/* ---------------------------------------------------------------- */

describe("in a Showdown", () => {
  /** A Non-Combat Showdown at the battlefield: p1 has Focus, p2 already passed it. */
  function showdown(defId: string) {
    const { state, ids } = setup([{ defId, seat: "p1", zone: "base" }]);
    const staged = produce(state, (draft) => {
      draft.showdown = {
        battlefield: draft.battlefields[0]!.card,
        kind: "nonCombat",
        focus: "p1",
        focusPasses: ["p2"],
        combat: null,
      };
      draft.chain.priority = "p1";
    });
    return { state: staged, gearId: ids[0]! };
  }

  it("an [Action] Add ability keeps Focus, the Focus passes and Priority (430.2, 346.1)", () => {
    const { state, gearId } = showdown("actionAddGear");
    const added = apply(state, activate(state, "p1", gearId, "add"));
    expect(added.runePools.p1.energy).toBe(1);
    expect(added.chain.items).toEqual([]);
    expect(added.showdown).toMatchObject({ focus: "p1", focusPasses: ["p2"] });
    expect(added.chain.priority).toBe("p1");
  });

  it("another [Action] ability restarts the Focus passes, and Focus passes when it resolves (346, 347.2.a)", () => {
    const { state, gearId } = showdown("actionDrawGear");
    const activated = apply(state, activate(state, "p1", gearId));
    expect(activated.showdown!.focusPasses).toEqual([]);
    const resolved = pass(pass(activated, "p1"), "p2");
    expect(resolved.chain.items).toEqual([]);
    expect(resolved.showdown!.focus).toBe("p2");
  });

  it("an ability without [Action] cannot be activated in it (381)", () => {
    const { state, gearId } = showdown("addGear");
    expect(rejection(state, activate(state, "p1", gearId, "add"))).toBe("invalid_timing");
  });
});

/* ---------------------------------------------------------------- */
/*  The pipeline's hooks and the cost payer (403–405)               */
/* ---------------------------------------------------------------- */

describe("costs beyond the Rune Pool, and the pipeline's hooks", () => {
  /** Pays "any amount of energy" with all the energy in the pool. */
  const allEnergy: CostPayer = {
    canPay: (_state, cost) => cost.payAny?.of === "energy",
    pay: (draft, _cost, payer) => {
      const paid = draft.runePools[payer].energy;
      draft.runePools[payer].energy = 0;
      return paid;
    },
  };

  it("pays the other parts through the cost payer and binds a payAny amount for the effect", () => {
    const { state, ids } = setup([{ defId: "payAnyGear", seat: "p1", zone: "base" }]);
    const rules = engineRules({ costPayer: allEnergy });
    const funded = withEnergy(state, "p1", 2);
    const hand = funded.players.p1.hand.length;
    const activated = applyIntent(funded, activate(funded, "p1", ids[0]!), DEFS, rules).state;
    expect(activated.runePools.p1.energy).toBe(0);
    expect(activated.chain.items[0]!.frame!.bindings).toEqual({ paid: 2 });
    const resolved = [
      { type: "passPriority", seat: "p1" },
      { type: "passPriority", seat: "p2" },
    ].reduce((s, intent) => applyIntent(s, intent as IntentInput, DEFS, rules).state, activated);
    expect(resolved.players.p1.hand).toHaveLength(hand + 2);
  });

  it("rejects a part the cost payer cannot pay (403.3)", () => {
    const { state, ids } = setup([{ defId: "killGear", seat: "p1", zone: "base" }]);
    expect(rejection(state, activate(state, "p1", ids[0]!))).toBe("cannot_pay_cost");
  });

  it("runs the cost hooks on the ability item (404.2–404.3)", () => {
    const seen: string[] = [];
    const cheaper: CostHook = (_state, item, cost) => {
      seen.push(`${item.kind}:${item.abilityId}`);
      return { ...cost, energy: cost.energy - 1 };
    };
    const rules = engineRules({
      stepHandlers: { add: testAdd as StepHandler },
      finalization: { costHooks: [cheaper] },
    });
    const { state, ids } = setup([{ defId: "drawGear", seat: "p1", zone: "base" }]);
    const activated = applyIntent(state, activate(state, "p1", ids[0]!), DEFS, rules).state;
    expect(seen).toEqual(["ability:draw"]);
    expect(activated.runePools.p1.energy).toBe(0);
    expect(activated.chain.items).toHaveLength(1);
  });
});
