import { produce } from "immer";
import { describe, expect, it } from "vitest";

import {
  applyIntent,
  cardInstanceId,
  engineRules,
  moveCard,
  objectsMatching,
  type CardDefinitionMap,
  type EngineRules,
  type GameState,
  type IntentInput,
  type Step,
} from "@/lib/sim/engine";
import { stepSchema } from "@/lib/sim/scripts";

import { DEFS as BASE, makeState } from "./fixtures";

/*
 * Counter (426) and making new choices (750–755), #66. p1 plays a spell from
 * c3; p2 answers with a Reaction from c7. c5 is p1's unit, c8 is p2's.
 */

const c = cardInstanceId;
const step = (value: object) => value as Step;
const sequence = (...steps: object[]) => step({ kind: "sequence", steps });

function spell(id: string, effect: Step, energyCost = 0) {
  return {
    id,
    name: id,
    type: "spell" as const,
    domains: [],
    energyCost,
    powerCost: [],
    tags: [],
    timing: "reaction" as const,
    effect,
  };
}

const counter = (type: string, cost?: object) =>
  sequence(
    {
      kind: "choose",
      filter: { type, ...(cost ? { cost } : {}) },
      count: { exact: 1 },
      bind: "item",
    },
    { kind: "counter", target: { bound: "item" } },
  );

const exhaustEnemies = step({ kind: "exhaust", target: { type: "unit", controller: "enemy" } });

const defs: CardDefinitionMap = {
  ...BASE,
  victim: spell("victim", exhaustEnemies),
  four: spell("four", exhaustEnemies, 4),
  expensive: spell("expensive", exhaustEnemies, 5),
  counter: spell("counter", counter("spell")),
  limited: spell("limited", counter("spell", { op: "lte", value: 4 })),
  abilityCounter: spell("abilityCounter", counter("ability")),
  redirect: spell(
    "redirect",
    sequence(
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "item" },
      { kind: "newChoices", target: { bound: "item" } },
    ),
  ),
  targeted: spell(
    "targeted",
    sequence(
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "exhaust", target: { bound: "unit" } },
    ),
  ),
  deflect: { ...BASE.unit!, id: "deflect", keywords: [{ id: "deflect", value: 2 }] },
  source: {
    ...BASE.unit!,
    id: "source",
    abilities: [
      { id: "act", kind: "activated", cost: { exhaustSelf: true }, effect: exhaustEnemies },
    ],
  },
};

/** Free spells: the tests are about the chain, not paying. */
const free = engineRules({
  finalization: { costHooks: [(_state, _item, cost) => ({ ...cost, energy: 0 })] },
});

function setup(first: string, reply: string): GameState {
  return produce(makeState(), (draft) => {
    draft.cards[c("c3")]!.defId = first;
    draft.cards[c("c7")]!.defId = reply;
  });
}

const act = (state: GameState, intent: IntentInput, rules: EngineRules = free) =>
  applyIntent(state, intent, defs, rules);

/** p1 passes, p2 plays its Reaction (c7) and passes: p1 to pass so it resolves. */
function respond(state: GameState, rules: EngineRules = free): GameState {
  let s = act(state, { type: "passPriority", seat: "p1" }, rules).state;
  s = act(s, { type: "playCard", seat: "p2", cardId: c("c7") }, rules).state;
  return act(s, { type: "passPriority", seat: "p2" }, rules).state;
}

describe("Counter (426)", () => {
  it("counters a spell: it leaves the chain for its owner's Trash, as a new object, without executing", () => {
    let s = act(setup("victim", "counter"), {
      type: "playCard",
      seat: "p1",
      cardId: c("c3"),
    }).state;
    const victim = s.chain.items[0]!;
    s = respond(s);
    const result = act(s, { type: "passPriority", seat: "p1" });
    expect(result.state.chain.items).toEqual([]);
    expect(result.state.cards[c("c8")]!.exhausted).toBe(false);
    const trashed = result.state.players.p1.trash[0]!;
    expect(trashed).not.toBe(victim.sourceId);
    expect(result.state.cards[trashed]!.defId).toBe("victim");
    expect(result.state.players.p2.trash).toHaveLength(1);
    expect(result.events).toContainEqual({
      kind: "countered",
      seat: "p1",
      item: victim.id,
      itemKind: "card",
      source: victim.sourceId,
      by: "p2",
    });
  });

  it('reads the printed cost (206): a cost 5 spell played for 0 cannot be chosen by "no more than [4]"', () => {
    let s = act(setup("expensive", "limited"), {
      type: "playCard",
      seat: "p1",
      cardId: c("c3"),
    }).state;
    s = act(s, { type: "passPriority", seat: "p1" }).state;
    expect(() => act(s, { type: "playCard", seat: "p2", cardId: c("c7") })).toThrow(
      /No legal choice/,
    );
  });

  it('"no more than [4]" counters a spell of printed cost 4', () => {
    let s = act(setup("four", "limited"), { type: "playCard", seat: "p1", cardId: c("c3") }).state;
    s = respond(s);
    const result = act(s, { type: "passPriority", seat: "p1" });
    expect(result.state.chain.items).toEqual([]);
    expect(result.state.cards[c("c8")]!.exhausted).toBe(false);
    expect(result.events.some((event) => event.kind === "countered")).toBe(true);
  });

  it("counters an activated ability: it leaves the chain, its effect does not happen and its source stays", () => {
    let s = produce(setup("victim", "abilityCounter"), (draft) => {
      draft.cards[c("c5")]!.defId = "source";
    });
    s = act(s, { type: "activateAbility", seat: "p1", sourceId: c("c5"), abilityId: "act" }).state;
    const ability = s.chain.items[0]!;
    expect(ability.kind).toBe("ability");
    s = respond(s);
    const result = act(s, { type: "passPriority", seat: "p1" });
    expect(result.state.chain.items).toEqual([]);
    expect(result.state.cards[c("c8")]!.exhausted).toBe(false);
    expect(result.state.players.p1.base).toContain(c("c5"));
    expect(result.state.players.p1.trash).toEqual([]);
    expect(result.events).toContainEqual(
      expect.objectContaining({ kind: "countered", item: ability.id, itemKind: "ability" }),
    );
  });

  it("an ability on the chain matches only a filter that names the type ability", () => {
    let s = produce(setup("victim", "abilityCounter"), (draft) => {
      draft.cards[c("c5")]!.defId = "source";
    });
    s = act(s, { type: "activateAbility", seat: "p1", sourceId: c("c5"), abilityId: "act" }).state;
    const ability = c(s.chain.items[0]!.id);
    const ctx = { defs, rules: free, source: null, controller: "p2" as const, bindings: {} };
    expect(objectsMatching(s, { type: "ability" }, ctx)).toEqual([ability]);
    expect(objectsMatching(s, { type: "ability", controller: "friendly" }, ctx)).toEqual([]);
    expect(objectsMatching(s, { type: "ability", not: { controller: "enemy" } }, ctx)).toEqual([]);
    expect(objectsMatching(s, { controller: "enemy" }, ctx)).not.toContain(ability);
  });

  it("moveCard taking a card off the chain marks the Cleanups of 319.5 and 319.1", () => {
    let s = act(setup("victim", "counter"), {
      type: "playCard",
      seat: "p1",
      cardId: c("c3"),
    }).state;
    expect(s.pendingTasks).toEqual([]);
    s = produce(s, (draft) => {
      moveCard(draft, draft.chain.items[0]!.sourceId!, { zone: "trash", seat: "p1" });
    });
    expect(s.chain.items).toEqual([]);
    expect(s.pendingTasks).toEqual([
      expect.objectContaining({
        kind: "cleanup",
        reasons: expect.arrayContaining(["chainItemRemoved", "openClosedTransition"]),
      }),
    ]);
  });
});

describe("Making new choices (750–755)", () => {
  /** p1's `targeted` on c8; p2 has c6 (Deflect 2) in Base too, and answers with `redirect`. */
  function redirected() {
    // Deflect as a cost hook: +2 Energy for each Deflect unit targeted (809).
    const deflectRules = engineRules({
      finalization: {
        costHooks: [
          (state, item, cost) => ({
            ...cost,
            energy: Object.values(item.frame?.targets ?? {})
              .flat()
              .some((id) => state.cards[id]?.defId === "deflect")
              ? 2
              : 0,
          }),
        ],
      },
    });
    let s = produce(setup("targeted", "redirect"), (draft) => {
      draft.cards[c("c6")]!.defId = "deflect";
      draft.players.p2.mainDeck = [];
      draft.players.p2.base.push(c("c6"));
    });
    const send = (intent: IntentInput) => {
      const result = act(s, intent, deflectRules);
      s = result.state;
      return result;
    };
    const choose = (answer: string[]) =>
      send({
        type: "decide",
        seat: s.pendingDecision!.seat,
        decisionId: s.pendingDecision!.id,
        answer,
      });
    return { get: () => s, send, choose };
  }

  it("asks the spell's controller to choose again; a Deflect target chosen now costs nothing (755)", () => {
    const { get, send, choose } = redirected();
    send({ type: "playCard", seat: "p1", cardId: c("c3") });
    choose(["c8"]);
    const target = get().chain.items[0]!.id;
    send({ type: "passPriority", seat: "p1" });
    send({ type: "playCard", seat: "p2", cardId: c("c7") });
    send({ type: "passPriority", seat: "p2" });
    send({ type: "passPriority", seat: "p1" });
    expect(get().pendingDecision).toMatchObject({
      seat: "p1",
      kind: "chooseObjects",
      options: [c("c6"), c("c8")],
    });
    const pools = get().runePools;
    const result = choose(["c6"]);
    expect(get().runePools).toEqual(pools);
    expect(get().chain.items).toHaveLength(1);
    expect(get().chain.items[0]!.frame?.targets).toEqual({ unit: [c("c6")] });
    expect(result.events).toContainEqual({
      kind: "targeted",
      seat: "p1",
      item: target,
      source: get().chain.items[0]!.sourceId,
      sourceType: "spell",
      targets: [c("c6")],
      snapshot: [{ target: c("c6"), defId: "deflect", owner: "p2", controller: "p2" }],
      sourceDefId: "targeted",
    });
    send({ type: "passPriority", seat: "p1" });
    send({ type: "passPriority", seat: "p2" });
    expect(get().cards[c("c6")]!.exhausted).toBe(true);
    expect(get().cards[c("c8")]!.exhausted).toBe(false);
  });

  it("with one legal choice it is remade without a decision, and targets it again (754)", () => {
    let s = act(setup("targeted", "redirect"), {
      type: "playCard",
      seat: "p1",
      cardId: c("c3"),
    }).state;
    const item = s.chain.items[0]!;
    expect(item.frame?.targets).toEqual({ unit: [c("c8")] });
    s = respond(s);
    const result = act(s, { type: "passPriority", seat: "p1" });
    expect(result.state.pendingDecision).toBeNull();
    expect(result.events).toContainEqual(
      expect.objectContaining({ kind: "targeted", item: item.id, targets: [c("c8")] }),
    );
    expect(result.state.chain.items[0]!.frame?.targets).toEqual({ unit: [c("c8")] });
  });

  it("is negated when the choices cannot be remade (753.2)", () => {
    let s = act(setup("targeted", "redirect"), {
      type: "playCard",
      seat: "p1",
      cardId: c("c3"),
    }).state;
    s = respond(s);
    // The only enemy unit leaves the board before the new choices.
    s = produce(s, (draft) => {
      moveCard(draft, c("c8"), { zone: "trash", seat: "p2" });
      draft.pendingTasks = [];
    });
    const result = act(s, { type: "passPriority", seat: "p1" });
    expect(result.state.pendingDecision).toBeNull();
    expect(result.events.filter((event) => event.kind === "targeted")).toEqual([]);
    expect(result.state.chain.items[0]!.frame?.targets).toEqual({ unit: [c("c8")] });
  });
});

describe("Scripts", () => {
  it("validate counter, newChoices and the ability type", () => {
    expect(stepSchema.safeParse(counter("ability")).success).toBe(true);
    expect(stepSchema.safeParse({ kind: "newChoices", target: { bound: "item" } }).success).toBe(
      true,
    );
    expect(stepSchema.safeParse({ kind: "counter", target: "self" }).success).toBe(false);
  });
});
