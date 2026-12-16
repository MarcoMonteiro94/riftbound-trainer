import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import { findCatalogCard, toCardDefinition } from "@/lib/sim/cards";
import {
  applyIntent,
  cardInstanceId,
  IllegalIntentError,
  type Ability,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type Seat,
  type Step,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Cards                                                           */
/* ---------------------------------------------------------------- */

const REACTION = [{ id: "reaction" as const }];

function gear(id: string, abilities: readonly Ability[]): CardDefinition {
  return {
    id,
    name: id,
    type: "gear",
    domains: ["body"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    abilities,
  };
}

/**
 * A non-basic rune that exists only as a script: "[Reaction][>] [E]: Add [1][A]".
 * Nothing in the engine knows it; the script is validated like any other.
 */
const FAKE_RUNE_SCRIPT = buildScriptMap([
  {
    name: "Fake Rune",
    abilities: [
      {
        id: "exhaust",
        kind: "activated",
        keywords: REACTION,
        cost: { exhaustSelf: true },
        effect: { kind: "add", energy: 1, power: ["A"] },
      },
    ],
  },
])["Fake Rune"]!;

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  // The Fury Rune from the catalog: its abilities come only from its script.
  furyRune: { ...toCardDefinition(findCatalogCard("Fury Rune")!), id: "furyRune" },
  fakeRune: {
    id: "fakeRune",
    name: "Fake Rune",
    type: "rune",
    domains: ["chaos"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    abilities: FAKE_RUNE_SCRIPT.abilities,
  },
  // "[Reaction][>] [E]: Add [A]."
  universalGear: gear("universalGear", [
    {
      id: "add",
      kind: "activated",
      keywords: REACTION,
      cost: { exhaustSelf: true },
      effect: { kind: "add", power: ["A"] },
    },
  ]),
  // "[E]: Add [1]." (no Reaction)
  plainAddGear: gear("plainAddGear", [
    {
      id: "add",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 1 },
    },
  ]),
  // "[Reaction][>] [E]: Add [1]."
  reactionAddGear: gear("reactionAddGear", [
    {
      id: "add",
      kind: "activated",
      keywords: REACTION,
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 1 },
    },
  ]),
  // Ancient Henge (204.3): "[E]: [Reaction] — Pay any amount of Energy to Add that much [A]."
  henge: gear("henge", [
    {
      id: "add",
      kind: "activated",
      keywords: REACTION,
      cost: { exhaustSelf: true },
      effect: {
        kind: "payToDo",
        cost: { payAny: { of: "energy", bind: "paid" } },
        step: { kind: "add", universal: { bound: "paid" } },
      },
    },
  ]),
  // "[Reaction][>] Draw 1.": not an Add.
  reactionDrawGear: gear("reactionDrawGear", [
    {
      id: "draw",
      kind: "activated",
      keywords: REACTION,
      cost: {},
      effect: { kind: "draw", amount: 1 } as Step,
    },
  ]),
  // "Pay any amount of Energy: Draw that many." An amount chosen in the cost itself is not modelled.
  payAnyCostGear: gear("payAnyCostGear", [
    {
      id: "draw",
      kind: "activated",
      cost: { payAny: { of: "energy", bind: "paid" } },
      effect: { kind: "draw", amount: { bound: "paid" } } as Step,
    },
  ]),
  // "[E]: You may pay any amount of Power to Add that much [A]": Power amounts are not modelled.
  powerHenge: gear("powerHenge", [
    {
      id: "add",
      kind: "activated",
      keywords: REACTION,
      cost: { exhaustSelf: true },
      effect: {
        kind: "payToDo",
        cost: { payAny: { of: "power", bind: "paid" } },
        step: { kind: "add", universal: { bound: "paid" } },
      },
    },
  ]),
  // A {0, [R]} unit.
  furyUnit: { ...BASE_DEFS.unit!, id: "furyUnit", energyCost: 0, powerCost: ["fury"] },
  // A {1} unit.
  oneUnit: { ...BASE_DEFS.unit!, id: "oneUnit", energyCost: 1, powerCost: [] },
  // A {1} [Reaction] spell with no text.
  reactionSpell: {
    id: "reactionSpell",
    name: "reactionSpell",
    type: "spell",
    domains: ["calm"],
    energyCost: 1,
    powerCost: [],
    tags: [],
    timing: "reaction",
  },
  plainSpell: {
    id: "plainSpell",
    name: "plainSpell",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
  // "Add [1]. You may draw 1.": the Add happens while the spell resolves (430.2).
  addThenMaySpell: {
    id: "addThenMaySpell",
    name: "addThenMaySpell",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "add", energy: 1 },
        { kind: "may", step: { kind: "draw", amount: 1 } as Step },
      ],
    },
  },
};

/* ---------------------------------------------------------------- */
/*  Helpers                                                         */
/* ---------------------------------------------------------------- */

type Zone = "hand" | "base";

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

const run = (state: GameState, intent: IntentInput) => applyIntent(state, intent, DEFS);
const apply = (state: GameState, intent: IntentInput) => run(state, intent).state;
const pass = (state: GameState, seat: Seat) => apply(state, { type: "passPriority", seat });

function rejection(state: GameState, intent: IntentInput): IllegalIntentCode | null {
  try {
    run(state, intent);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return null;
}

/* ---------------------------------------------------------------- */
/*  The Basic Runes as scripts (164.2)                              */
/* ---------------------------------------------------------------- */

describe("a Fury Rune defined only by its script (164.2)", () => {
  it("gets both abilities from the script, not from the engine", () => {
    expect(CARD_SCRIPTS["Fury Rune"]!.abilities.map((ability) => ability.id)).toEqual([
      "exhaust",
      "recycle",
    ]);
    expect(DEFS.furyRune!.abilities).toEqual(CARD_SCRIPTS["Fury Rune"]!.abilities);
    for (const name of [
      "Body Rune",
      "Calm Rune",
      "Chaos Rune",
      "Fury Rune",
      "Mind Rune",
      "Order Rune",
    ]) {
      expect(toCardDefinition(findCatalogCard(name)!).abilities).toHaveLength(2);
    }
  });

  it("exhaust adds 1 Energy", () => {
    const { state, ids } = setup([{ defId: "furyRune", seat: "p1", zone: "base" }]);
    const { state: next, events } = run(state, {
      type: "activateRune",
      seat: "p1",
      runeId: ids[0]!,
      ability: "exhaust",
    });
    expect(next.runePools.p1.energy).toBe(1);
    expect(next.cards[ids[0]!]!.exhausted).toBe(true);
    expect(next.chain.items).toEqual([]);
    expect(events[0]).toEqual({
      kind: "runeActivated",
      seat: "p1",
      rune: ids[0],
      ability: "exhaust",
      added: { energy: 1 },
    });
  });

  it("recycle adds 1 Fury Power and sends the rune to the bottom of the Rune Deck", () => {
    const { state, ids } = setup([{ defId: "furyRune", seat: "p1", zone: "base" }]);
    const deck = state.players.p1.runeDeck;
    const next = apply(state, {
      type: "activateRune",
      seat: "p1",
      runeId: ids[0]!,
      ability: "recycle",
    });
    expect(next.runePools.p1.power.fury).toBe(1);
    expect(next.runePools.p1.universal).toBe(0);
    expect(next.players.p1.base).not.toContain(ids[0]);
    expect(next.players.p1.runeDeck.slice(0, -1)).toEqual(deck);
    expect(next.cards[next.players.p1.runeDeck.at(-1)!]!.defId).toBe("furyRune");
  });

  it("recycle also works through activateAbility, reading [C] where the rune went", () => {
    const { state, ids } = setup([{ defId: "furyRune", seat: "p1", zone: "base" }]);
    const next = apply(state, {
      type: "activateAbility",
      seat: "p1",
      sourceId: ids[0]!,
      abilityId: "recycle",
    });
    expect(next.runePools.p1.power.fury).toBe(1);
    expect(next.chain.items).toEqual([]);
  });
});

/* ---------------------------------------------------------------- */
/*  payWith with any Add ability (357.1.a, 430.3)                   */
/* ---------------------------------------------------------------- */

describe("payWith with a gear's '[Reaction] [E]: Add [A]'", () => {
  it("pays the [R] of a unit with universal Power", () => {
    const { state, ids } = setup([
      { defId: "furyUnit", seat: "p1", zone: "hand" },
      { defId: "universalGear", seat: "p1", zone: "base" },
    ]);
    const [unit, gearId] = ids as [CardInstanceId, CardInstanceId];
    const { state: next, events } = run(state, {
      type: "playCard",
      seat: "p1",
      cardId: unit,
      payWith: [{ sourceId: gearId, abilityId: "add" }],
    });
    expect(next.players.p1.hand).not.toContain(unit);
    expect(next.players.p1.base.map((id) => next.cards[id]!.defId)).toContain("furyUnit");
    expect(next.cards[gearId]!.exhausted).toBe(true);
    expect(next.runePools.p1).toMatchObject({ universal: 0, energy: 0 });
    expect(events).toContainEqual({
      kind: "abilityActivated",
      seat: "p1",
      source: gearId,
      defId: "universalGear",
      abilityId: "add",
      energyCost: 0,
      item: null,
    });
  });

  it("rejects an ability that does not Add, and leaves everything as it was", () => {
    const { state, ids } = setup([
      { defId: "oneUnit", seat: "p1", zone: "hand" },
      { defId: "reactionDrawGear", seat: "p1", zone: "base" },
    ]);
    const intent: IntentInput = {
      type: "playCard",
      seat: "p1",
      cardId: ids[0]!,
      payWith: [{ sourceId: ids[1]!, abilityId: "draw" }],
    };
    expect(rejection(state, intent)).toBe("invalid_intent");
  });
});

describe("an Add ability without [Reaction] in payWith (381, 430.3)", () => {
  /** p1 played a spell and passed: p2 holds Priority on p1's turn, with a [Reaction] spell. */
  function closedForP2(addGear: string) {
    const { state, ids } = setup([
      { defId: "plainSpell", seat: "p1", zone: "hand" },
      { defId: "reactionSpell", seat: "p2", zone: "hand" },
      { defId: addGear, seat: "p2", zone: "base" },
    ]);
    const closed = pass(apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! }), "p1");
    const intent: IntentInput = {
      type: "playCard",
      seat: "p2",
      cardId: ids[1]!,
      payWith: [{ sourceId: ids[2]!, abilityId: "add" }],
    };
    return { state: closed, intent, gearId: ids[2]! };
  }

  it("cannot pay on the opponent's turn", () => {
    const { state, intent, gearId } = closedForP2("plainAddGear");
    expect(rejection(state, intent)).toBe("invalid_timing");
    expect(state.cards[gearId]!.exhausted).toBe(false);
  });

  it("the same Add with [Reaction] can", () => {
    const { state, intent, gearId } = closedForP2("reactionAddGear");
    const next = apply(state, intent);
    expect(next.cards[gearId]!.exhausted).toBe(true);
    expect(next.chain.items).toHaveLength(2);
  });

  it("can pay in its controller's own Main Phase, Neutral Open", () => {
    const { state, ids } = setup([
      { defId: "oneUnit", seat: "p1", zone: "hand" },
      { defId: "plainAddGear", seat: "p1", zone: "base" },
    ]);
    const next = apply(state, {
      type: "playCard",
      seat: "p1",
      cardId: ids[0]!,
      payWith: [{ sourceId: ids[1]!, abilityId: "add" }],
    });
    expect(next.cards[ids[1]!]!.exhausted).toBe(true);
    expect(next.runePools.p1.energy).toBe(0);
  });
});

/* ---------------------------------------------------------------- */
/*  430.2: an Add during a resolution                               */
/* ---------------------------------------------------------------- */

describe("an Add during the resolution of a spell (430.2)", () => {
  it("resolves at once and puts nothing on the chain", () => {
    const { state, ids } = setup([{ defId: "addThenMaySpell", seat: "p1", zone: "hand" }]);
    const played = apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! });
    const spellItems = played.chain.items.map((item) => item.id);
    // Both pass: the spell resolves, Adds and stops on its "may".
    const resolving = pass(pass(played, "p1"), "p2");
    expect(resolving.pendingDecision).not.toBeNull();
    expect(resolving.runePools.p1.energy).toBe(1);
    expect(resolving.chain.items.map((item) => item.id)).toEqual(spellItems);
  });

  it("a rune's Add Reaction on a Closed chain adds at once, with no chain item", () => {
    const { state, ids } = setup([
      { defId: "plainSpell", seat: "p1", zone: "hand" },
      { defId: "furyRune", seat: "p2", zone: "base" },
    ]);
    const closed = pass(apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! }), "p1");
    const next = apply(closed, {
      type: "activateRune",
      seat: "p2",
      runeId: ids[1]!,
      ability: "exhaust",
    });
    expect(next.runePools.p2.energy).toBe(1);
    expect(next.chain).toEqual(closed.chain);
  });
});

/* ---------------------------------------------------------------- */
/*  Extensibility: a non-basic rune is only a script                */
/* ---------------------------------------------------------------- */

describe("a fake non-basic rune '[E]: Add [1][A]' (extensibility)", () => {
  it("works through activateRune with no engine change", () => {
    const { state, ids } = setup([{ defId: "fakeRune", seat: "p1", zone: "base" }]);
    const { state: next, events } = run(state, {
      type: "activateRune",
      seat: "p1",
      runeId: ids[0]!,
      ability: "exhaust",
    });
    expect(next.runePools.p1).toMatchObject({ energy: 1, universal: 1 });
    expect(next.cards[ids[0]!]!.exhausted).toBe(true);
    expect(events[0]).toMatchObject({ kind: "abilityActivated", abilityId: "exhaust", item: null });
    // It has no recycle ability: its script did not give it one.
    expect(
      rejection(next, { type: "activateRune", seat: "p1", runeId: ids[0]!, ability: "recycle" }),
    ).toBe("unknown_ability");
  });

  it("pays a {1, [R]} unit in payWith", () => {
    const { state, ids } = setup([
      { defId: "unit", seat: "p1", zone: "hand" },
      { defId: "fakeRune", seat: "p1", zone: "base" },
    ]);
    const withEnergy = produce(state, (draft) => {
      draft.runePools.p1.energy = 1; // the unit costs {2, [R]}
    });
    const next = apply(withEnergy, {
      type: "playCard",
      seat: "p1",
      cardId: ids[0]!,
      payWith: [{ runeId: ids[1]!, ability: "exhaust" }],
    });
    expect(next.players.p1.hand).not.toContain(ids[0]);
    expect(next.runePools.p1).toMatchObject({ energy: 0, universal: 0 });
  });
});

/* ---------------------------------------------------------------- */
/*  204.3: "Pay any amount of Energy to Add that much [A]"          */
/* ---------------------------------------------------------------- */

describe("Ancient Henge: 'Pay any amount of Energy to Add that much [A]' (204.3)", () => {
  function henge(energy: number) {
    const { state, ids } = setup([{ defId: "henge", seat: "p1", zone: "base" }]);
    const funded = produce(state, (draft) => {
      draft.runePools.p1.energy = energy;
    });
    return { state: funded, hengeId: ids[0]! };
  }

  it("asks how much (0 to the pool's Energy) and Adds that much universal Power", () => {
    const { state, hengeId } = henge(3);
    const asked = apply(state, {
      type: "activateAbility",
      seat: "p1",
      sourceId: hengeId,
      abilityId: "add",
    });
    const decision = asked.pendingDecision!;
    expect(decision.kind).toBe("chooseNumber");
    expect(decision.options).toEqual([0, 1, 2, 3]);

    const done = apply(asked, {
      type: "decide",
      seat: "p1",
      decisionId: decision.id,
      answer: 2,
    });
    expect(done.runePools.p1).toMatchObject({ energy: 1, universal: 2 });
    expect(done.pendingDecision).toBeNull();
    expect(done.chain.items).toEqual([]);
  });

  it("with an empty pool pays 0 and Adds nothing, without asking", () => {
    const { state, hengeId } = henge(0);
    const next = apply(state, {
      type: "activateAbility",
      seat: "p1",
      sourceId: hengeId,
      abilityId: "add",
    });
    expect(next.pendingDecision).toBeNull();
    expect(next.runePools.p1).toMatchObject({ energy: 0, universal: 0 });
    expect(next.cards[hengeId]!.exhausted).toBe(true);
  });

  it("cannot be used in payWith, where nothing may wait on a decision", () => {
    const { state, ids } = setup([
      { defId: "oneUnit", seat: "p1", zone: "hand" },
      { defId: "henge", seat: "p1", zone: "base" },
    ]);
    const funded = produce(state, (draft) => {
      draft.runePools.p1.energy = 2;
    });
    expect(
      rejection(funded, {
        type: "playCard",
        seat: "p1",
        cardId: ids[0]!,
        payWith: [{ sourceId: ids[1]!, abilityId: "add" }],
      }),
    ).toBe("invalid_intent");
  });

  it("on a Closed chain, gives Priority and the passes back as they were (430.2)", () => {
    const { state, ids } = setup([
      { defId: "plainSpell", seat: "p1", zone: "hand" },
      { defId: "henge", seat: "p2", zone: "base" },
    ]);
    const closed = produce(
      pass(apply(state, { type: "playCard", seat: "p1", cardId: ids[0]! }), "p1"),
      (draft) => {
        draft.runePools.p2.energy = 3;
      },
    );
    expect(closed.chain).toMatchObject({ priority: "p2", passes: ["p1"] });
    const asked = apply(closed, {
      type: "activateAbility",
      seat: "p2",
      sourceId: ids[1]!,
      abilityId: "add",
    });
    const done = apply(asked, {
      type: "decide",
      seat: "p2",
      decisionId: asked.pendingDecision!.id,
      answer: 2,
    });
    expect(done.runePools.p2).toMatchObject({ energy: 1, universal: 2 });
    expect(done.chain.items.map((item) => item.id)).toEqual(
      closed.chain.items.map((item) => item.id),
    );
    expect(done.chain).toMatchObject({ priority: "p2", passes: ["p1"] });
  });

  it("an activation cost of 'any amount' is still refused, never paid as 0", () => {
    const { state, ids } = setup([{ defId: "payAnyCostGear", seat: "p1", zone: "base" }]);
    const funded = produce(state, (draft) => {
      draft.runePools.p1.energy = 3;
    });
    expect(
      rejection(funded, {
        type: "activateAbility",
        seat: "p1",
        sourceId: ids[0]!,
        abilityId: "draw",
      }),
    ).toBe("cannot_pay_cost");
  });

  it("'Pay any amount of Power' asks how much and Adds that much universal Power (204.3)", () => {
    const { state, ids } = setup([{ defId: "powerHenge", seat: "p1", zone: "base" }]);
    const funded = produce(state, (draft) => {
      draft.runePools.p1.power.fury = 2;
    });
    const asked = apply(funded, {
      type: "activateAbility",
      seat: "p1",
      sourceId: ids[0]!,
      abilityId: "add",
    });
    const decision = asked.pendingDecision!;
    expect(decision.kind).toBe("chooseNumber");
    expect(decision.options).toEqual([0, 1, 2]);
    const done = apply(asked, {
      type: "decide",
      seat: "p1",
      decisionId: decision.id,
      answer: 2,
    });
    expect(done.pendingDecision).toBeNull();
    expect(done.runePools.p1).toMatchObject({ universal: 2, power: { fury: 0 } });
    expect(done.cards[ids[0]!]!.exhausted).toBe(true);
  });
});
