import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  addEffect,
  applyIntent,
  assertConservation,
  bonusDamageOf,
  dealDamage,
  establishControl,
  getMight,
  hashState,
  isLegalAssignment,
  keywordsOf,
  legalIntents,
  moveCard,
  moveUnits,
  perform,
  projectState,
  settleChain,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type KeywordInstance,
  type Location,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "./fixtures/build-state";

/* ---------------------------------------------------------------- */
/*  Cards                                                           */
/* ---------------------------------------------------------------- */

const unit = (
  id: string,
  might: number,
  keywords: readonly KeywordInstance[] = [],
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  keywords,
  ...extra,
});

const DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  plain3: unit("plain3", 3),
  plain4: unit("plain4", 4),
  gear: {
    id: "gear",
    name: "gear",
    type: "gear",
    domains: [],
    energyCost: 0,
    powerCost: [],
    tags: ["Equipment"],
  },
  hunter: unit("hunter", 3, [{ id: "hunt", value: 2 }]),
  twoHunts: unit("twoHunts", 3, [{ id: "hunt", value: 2 }, { id: "hunt" }]),
  disarmer: unit("disarmer", 3, [{ id: "disarm" }]),
  twoDisarms: unit("twoDisarms", 3, [{ id: "disarm" }, { id: "disarm" }]),
  ganker: unit("ganker", 3, [{ id: "ganking" }]),
  assaulter: unit("assaulter", 3, [{ id: "assault", value: 2 }]),
  shielded: unit("shielded", 3, [{ id: "shield", value: 2 }]),
  tank: unit("tank", 1, [{ id: "tank" }]),
  backline: unit("backline", 1, [{ id: "backline" }]),
  tankBackline: unit("tankBackline", 1, [{ id: "tank" }, { id: "backline" }]),
  /** "Your spells and abilities deal 1 Bonus Damage." */
  annie: unit("annie", 3, [], {
    abilities: [
      {
        id: "bonus",
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: { kind: "bonusDamage", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ],
  }),
};

const ids = (state: GameState, seat: Seat) => [...state.players[seat].base];

/** Moves `unitIds` to battlefield `index` and, when given, makes `seat` control it. */
function stand(
  state: GameState,
  unitIds: readonly CardInstanceId[],
  index = 0,
  controller: Seat | null = null,
): GameState {
  return produce(state, (draft) => {
    for (const id of unitIds) {
      moveCard(draft, id, { zone: "battlefield", battlefield: index, slot: "units" });
    }
    draft.battlefields[index]!.controller = controller;
  });
}

const act = (state: GameState, intent: Parameters<typeof applyIntent>[1]) =>
  applyIntent(state, intent, DEFS);

function passBoth(state: GameState): GameState {
  let next = state;
  for (let i = 0; i < 6 && next.chain.items.length > 0; i += 1) {
    if (next.pendingDecision) break;
    next = act(next, { type: "passPriority", seat: next.chain.priority! }).state;
  }
  return next;
}

/** Deal `amount` as a resolving effect would, then settle the chain. */
function dealTo(state: GameState, target: CardInstanceId, amount: number, controller: Seat = "p1") {
  return produce(state, (draft) => {
    dealDamage(
      draft,
      [{ unit: target, amount }],
      { source: null, responsible: controller, rules: DEFAULT_RULES },
      [],
    );
  });
}

/* ---------------------------------------------------------------- */
/*  Hunt (823)                                                      */
/* ---------------------------------------------------------------- */

describe("Hunt (823)", () => {
  it("Hunt 2 on a unit that conquers gives 2 XP to its controller", () => {
    const start = buildState({ p1: { base: ["hunter"] } });
    const [hunter] = ids(start, "p1");
    const at = stand(start, [hunter!]);
    const bf = at.battlefields[0]!.card;
    const events: GameEvent[] = [];
    const after = produce(at, (draft) => {
      establishControl(draft, bf, "p1", { defs: DEFS, rules: DEFAULT_RULES, events });
      settleChain(draft, {
        defs: DEFS,
        rules: DEFAULT_RULES,
        prior: { events, before: at },
      });
    });
    expect(after.chain.items).toMatchObject([{ origin: "triggered", abilityId: "kw:hunt:0" }]);
    const resolved = passBoth(after);
    expect(resolved.players.p1.xp).toBe(2);
  });

  it("is also a Hold Effect: it triggers when its unit holds (823.1.b)", () => {
    const start = buildState({ turnPlayer: "p2", p1: { base: ["hunter"] } });
    const [hunter] = ids(start, "p1");
    const held = stand(start, [hunter!], 0, "p1");
    // p2 ends the turn; p1's Scoring Step holds the battlefield.
    const after = act(held, { type: "endTurn", seat: "p2" }).state;
    expect(after.players.p1.points).toBe(1);
    expect(after.chain.items).toMatchObject([{ origin: "triggered", abilityId: "kw:hunt:0" }]);
    expect(passBoth(after).players.p1.xp).toBe(2);
  });

  it("Hunt 2 and Hunt (1) on one unit sum to one trigger of 3 XP (823.2)", () => {
    const start = buildState({ p1: { base: ["twoHunts"] } });
    const [hunter] = ids(start, "p1");
    const at = stand(start, [hunter!]);
    const events: GameEvent[] = [];
    const after = produce(at, (draft) => {
      establishControl(draft, at.battlefields[0]!.card, "p1", {
        defs: DEFS,
        rules: DEFAULT_RULES,
        events,
      });
      settleChain(draft, { defs: DEFS, rules: DEFAULT_RULES, prior: { events, before: at } });
    });
    expect(after.chain.items).toHaveLength(1);
    expect(passBoth(after).players.p1.xp).toBe(3);
  });

  it("does not trigger for a unit that was not at the battlefield", () => {
    const start = buildState({ p1: { base: ["hunter", "plain3"] } });
    const [hunter, other] = ids(start, "p1");
    const at = stand(start, [other!]);
    const events: GameEvent[] = [];
    const after = produce(at, (draft) => {
      establishControl(draft, at.battlefields[0]!.card, "p1", {
        defs: DEFS,
        rules: DEFAULT_RULES,
        events,
      });
      settleChain(draft, { defs: DEFS, rules: DEFAULT_RULES, prior: { events, before: at } });
    });
    expect(hunter && after.chain.items).toEqual([]);
  });
});

/* ---------------------------------------------------------------- */
/*  Disarm (831)                                                    */
/* ---------------------------------------------------------------- */

/** p1 attacks battlefield 0 (p2's) with `attackers`; p2 defends with `defenders`. */
function combat(attackers: string[], defenders: string[]) {
  const base = buildState({ p1: { base: attackers }, p2: { base: defenders } });
  const attack = [...base.players.p1.base];
  const defend = [...base.players.p2.base];
  const bf = base.battlefields[0]!.card;
  const state = produce(base, (draft) => {
    for (const id of [...attack, ...defend]) {
      moveCard(draft, id, { zone: "battlefield", battlefield: 0, slot: "units" });
    }
    const field = draft.battlefields[0]!;
    field.controller = "p2";
    field.contestedBy = "p1";
    draft.chain.priority = "p1";
    draft.showdown = {
      battlefield: bf,
      kind: "combat",
      focus: "p1",
      focusPasses: [],
      combat: {
        attacker: "p1",
        defender: "p2",
        designations: Object.fromEntries([
          ...attack.map((id) => [id, "attacker"] as const),
          ...defend.map((id) => [id, "defender"] as const),
        ]),
        step: "showdown",
      },
    };
  });
  assertConservation(state);
  return { state, attack, defend, bf };
}

describe("Disarm (831)", () => {
  /** The Attack Trigger of `attacker` as the Combat starts, put on the chain. */
  function attackTrigger(defs: string[]) {
    const { state, attack, defend, bf } = combat(defs, ["plain4"]);
    const events: GameEvent[] = [
      { kind: "combatStarted", battlefield: bf, attacker: "p1", defender: "p2" },
    ];
    const after = produce(state, (draft) => {
      settleChain(draft, { defs: DEFS, rules: DEFAULT_RULES, prior: { events, before: state } });
    });
    return { state: after, attack, defend };
  }

  it("Disarm 1 + Disarm 1 triggers once, with -2 Might to an enemy unit here", () => {
    const { state, defend } = attackTrigger(["twoDisarms"]);
    expect(state.chain.items).toHaveLength(1);
    const resolved = passBoth(state);
    expect(getMight(resolved, DEFS, defend[0]!, DEFAULT_RULES.effectProviders)).toBe(2);
  });

  it("a single Disarm gives -1", () => {
    const { state, defend } = attackTrigger(["disarmer"]);
    const resolved = passBoth(state);
    expect(getMight(resolved, DEFS, defend[0]!, DEFAULT_RULES.effectProviders)).toBe(3);
  });

  it("two units with Disarm each trigger on their own (831.1.d.1 is per unit)", () => {
    const { state } = attackTrigger(["disarmer", "disarmer"]);
    // Two triggers of one player: it orders them (383.3.d).
    expect(state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p1" });
  });

  it("a Defender with Disarm does not trigger (Attack Trigger, 831.1.b)", () => {
    const { state, bf } = combat(["plain3"], ["disarmer"]);
    const events: GameEvent[] = [
      { kind: "combatStarted", battlefield: bf, attacker: "p1", defender: "p2" },
    ];
    const after = produce(state, (draft) => {
      settleChain(draft, { defs: DEFS, rules: DEFAULT_RULES, prior: { events, before: state } });
    });
    expect(after.chain.items).toEqual([]);
  });
});

/* ---------------------------------------------------------------- */
/*  Ganking (810)                                                   */
/* ---------------------------------------------------------------- */

describe("Ganking (810, 144.4.c)", () => {
  const move = (state: GameState, unitIds: CardInstanceId[], destination: Location) => ({
    type: "standardMove" as const,
    seat: "p1" as const,
    unitIds,
    destination,
  });

  it("a unit with Ganking Standard Moves from a battlefield to another", () => {
    const start = buildState({ p1: { base: ["ganker"] } });
    const [ganker] = ids(start, "p1");
    const at = stand(start, [ganker!], 0);
    const target = at.battlefields[1]!.card;
    const { state } = act(at, move(at, [ganker!], { kind: "battlefield", id: target }));
    expect(state.battlefields[1]!.units).toEqual([ganker]);
    expect(state.cards[ganker!]!.exhausted).toBe(true);
  });

  it("without Ganking it cannot", () => {
    const start = buildState({ p1: { base: ["plain3"] } });
    const [plain] = ids(start, "p1");
    const at = stand(start, [plain!], 0);
    const target = at.battlefields[1]!.card;
    expect(() => act(at, move(at, [plain!], { kind: "battlefield", id: target }))).toThrow(
      /cannot Standard Move/,
    );
  });

  it("Ganking granted by an effect counts too, and it keeps the Base options (810.1.c.1)", () => {
    const start = buildState({ p1: { base: ["plain3"] } });
    const [plain] = ids(start, "p1");
    const at = produce(stand(start, [plain!], 0), (draft) => {
      addEffect(draft, DEFS, {
        sourceId: plain!,
        target: plain!,
        op: { kind: "grantKeyword", keyword: { id: "ganking" } },
        duration: "permanent",
      });
    });
    const target = at.battlefields[1]!.card;
    const back = act(at, move(at, [plain!], { kind: "base", seat: "p1" })).state;
    expect(back.players.p1.base).toEqual([plain]);
    expect(
      act(at, move(at, [plain!], { kind: "battlefield", id: target })).state.battlefields[1]!.units,
    ).toEqual([plain]);
  });

  it("lists the battlefield to battlefield Move among the legal intents only with Ganking", () => {
    const start = buildState({ p1: { base: ["ganker", "plain3"] } });
    const [ganker, plain] = ids(start, "p1");
    const at = stand(start, [ganker!, plain!], 0);
    const target = at.battlefields[1]!.card;
    const legal = legalIntents(at, "p1", DEFS).filter(
      (intent) =>
        intent.type === "standardMove" &&
        intent.destination.kind === "battlefield" &&
        intent.destination.id === target,
    );
    expect(
      legal.flatMap((intent) => (intent.type === "standardMove" ? [intent.unitIds] : [])),
    ).toEqual([[ganker]]);
  });
});

/* ---------------------------------------------------------------- */
/*  Assault, Shield, Tank, Backline in Combat                       */
/* ---------------------------------------------------------------- */

function damageDecision(state: GameState) {
  const [option] = state.pendingDecision!.options as unknown as {
    total: number;
    targets: { id: string; lethalRemaining: number | null; priority: number }[];
  }[];
  return option!;
}

function closeShowdown(state: GameState) {
  const first = act(state, { type: "passFocus", seat: "p1" });
  return act(first.state, { type: "passFocus", seat: "p2" }).state;
}

describe("Assault (807) and Shield (814) in Combat", () => {
  it("an Attacker with Assault 2 has +2 Might: the summed Might is 5", () => {
    const { state, attack, defend } = combat(["assaulter"], ["plain4", "plain4"]);
    const providers = DEFAULT_RULES.effectProviders;
    expect(getMight(state, DEFS, attack[0]!, providers)).toBe(5);
    expect(damageDecision(closeShowdown(state)).total).toBe(5);
    expect(getMight(state, DEFS, defend[0]!, providers)).toBe(4);
  });

  it("the Attacker Might is the printed one with no Assault, and the bonus does not apply to a Defender", () => {
    const { state, defend } = combat(["plain3"], ["assaulter"]);
    expect(getMight(state, DEFS, defend[0]!, DEFAULT_RULES.effectProviders)).toBe(3);
  });

  it("a Defender with Shield 2 has +2 Might and the Attacker needs that much for lethal", () => {
    const { state, defend } = combat(["plain4", "plain4"], ["shielded", "plain4"]);
    expect(getMight(state, DEFS, defend[0]!, DEFAULT_RULES.effectProviders)).toBe(5);
    const decision = damageDecision(closeShowdown(state));
    expect(decision.targets[0]).toMatchObject({ id: defend[0], lethalRemaining: 5 });
  });

  it("granted Assault and printed Assault are summed (807.2)", () => {
    const { state, attack } = combat(["assaulter"], ["plain4", "plain4"]);
    const granted = produce(state, (draft) => {
      addEffect(draft, DEFS, {
        sourceId: attack[0]!,
        target: attack[0]!,
        op: { kind: "grantKeyword", keyword: { id: "assault", value: 1 } },
        duration: "thisCombat",
      });
    });
    expect(getMight(granted, DEFS, attack[0]!, DEFAULT_RULES.effectProviders)).toBe(6);
    expect(keywordsOf(granted, DEFS, attack[0]!, DEFAULT_RULES.effectProviders)).toContainEqual({
      id: "assault",
      value: 3,
    });
  });

  it("the bonus ends with the Combat: no designation, no Assault Might (807.1.d.1)", () => {
    const { state, attack } = combat(["assaulter"], ["plain4"]);
    const over = produce(state, (draft) => {
      draft.showdown = null;
    });
    expect(getMight(over, DEFS, attack[0]!, DEFAULT_RULES.effectProviders)).toBe(3);
  });
});

describe("Tank (815) and Backline (826) in Combat damage assignment", () => {
  const priorities = (state: GameState) =>
    Object.fromEntries(damageDecision(state).targets.map((t) => [t.id, t.priority]));

  it("Tank is assigned lethal damage first, Backline last (467.2.c.6)", () => {
    const { state, defend } = combat(["plain4", "plain3"], ["plain3", "tank", "backline"]);
    const decision = damageDecision(closeShowdown(state));
    const priority = Object.fromEntries(decision.targets.map((t) => [t.id, t.priority]));
    expect(priority[defend[1]!]).toBeLessThan(priority[defend[0]!]!);
    expect(priority[defend[0]!]).toBeLessThan(priority[defend[2]!]!);
  });

  it("the Attacker cannot assign past the Tank before it has lethal", () => {
    const { state, defend } = combat(["plain4", "plain3"], ["plain3", "tank"]);
    const decided = closeShowdown(state);
    const wrong = { [defend[0]!]: 7 };
    expect(() =>
      act(decided, {
        type: "decide",
        seat: "p1",
        decisionId: decided.pendingDecision!.id,
        answer: wrong,
      }),
    ).toThrow();
    const right = { [defend[1]!]: 1, [defend[0]!]: 6 };
    const done = act(decided, {
      type: "decide",
      seat: "p1",
      decisionId: decided.pendingDecision!.id,
      answer: right,
    }).state;
    expect(done.pendingDecision?.seat).toBe("p2");
  });

  it("a unit with Tank and Backline is neither first nor last", () => {
    const { state, defend } = combat(["plain4", "plain3"], ["plain3", "tankBackline"]);
    const priority = priorities(closeShowdown(state));
    expect(priority[defend[0]!]).toBe(priority[defend[1]!]);
  });

  /**
   * #209: Tank (815.1.b) says to assign a unit with it before the units without it, Backline
   * (826) after the units without it. On a unit with both the two say the opposite of each
   * other against a unit with neither, so against that one it is free; against the others
   * each rule still holds: Tank-only before it, Backline-only after it.
   */
  describe("a unit with Tank and Backline (#209)", () => {
    // Lethal: tank 1, tankBackline 1, plain3 3, backline 1. The Attacker has 3 Might.
    const setup = () => {
      const { state, defend } = combat(["plain3"], ["tank", "tankBackline", "plain3", "backline"]);
      const [tank, both, plain, back] = defend as unknown as [string, string, string, string];
      const decided = closeShowdown(state);
      const { total, targets } = damageDecision(decided);
      const legal = (assignment: Record<string, number>) =>
        isLegalAssignment(total, targets, assignment).ok;
      return { tank, both, plain, back, legal, targets };
    };

    it("is as free as a unit with neither against it, in either order", () => {
      const { tank, both, plain, legal } = setup();
      // Tank first (1), then the two free ones in the order the player likes.
      expect(legal({ [tank]: 1, [both]: 1, [plain]: 1 })).toBe(true);
      expect(legal({ [tank]: 1, [plain]: 2 })).toBe(true);
    });

    it("still comes after a unit with only Tank (Backline: units without it first)", () => {
      const { both, plain, legal } = setup();
      expect(legal({ [both]: 3 })).toBe(false);
      expect(legal({ [both]: 1, [plain]: 2 })).toBe(false);
    });

    it("still comes before a unit with only Backline (Tank: before units without it)", () => {
      const { tank, back, legal } = setup();
      expect(legal({ [tank]: 1, [back]: 2 })).toBe(false);
    });

    it("is the same priority as a plain unit, so neither the order of the defenders nor of the rules changes it", () => {
      const { both, plain, tank, back, targets } = setup();
      const priority = Object.fromEntries(targets.map((t) => [t.id, t.priority]));
      expect(priority[both]).toBe(priority[plain]);
      expect(priority[tank]).toBeLessThan(priority[both]!);
      expect(priority[both]).toBeLessThan(priority[back]!);
    });
  });

  it("the lethal damage of a unit counts what a Prevent will absorb (438.5.a)", () => {
    const { state, defend } = combat(["plain4", "plain3"], ["plain3", "plain3"]);
    const prevented = produce(state, (draft) => {
      draft.replacements.push({
        id: "pv1",
        kind: "prevent",
        timestamp: 0,
        sourceId: null,
        controller: "p2",
        prevent: { target: defend[0]!, remaining: 2 },
      });
    });
    const decision = damageDecision(closeShowdown(prevented));
    expect(decision.targets.find((t) => t.id === defend[0])!.lethalRemaining).toBe(5);
    expect(decision.targets.find((t) => t.id === defend[1])!.lethalRemaining).toBe(3);
  });

  it("a Prevent 'all' makes the unit one that cannot be dealt damage (438.5.b)", () => {
    const { state, defend } = combat(["plain4", "plain3"], ["plain3", "plain3"]);
    const prevented = produce(state, (draft) => {
      draft.replacements.push({
        id: "pv1",
        kind: "prevent",
        timestamp: 0,
        sourceId: null,
        controller: "p2",
        prevent: { target: defend[0]!, remaining: "all" },
      });
    });
    const decision = damageDecision(closeShowdown(prevented));
    expect(decision.targets.find((t) => t.id === defend[0])!.lethalRemaining).toBeNull();
  });
});

/* ---------------------------------------------------------------- */
/*  Bonus Damage (712–715) and Prevent (438)                         */
/* ---------------------------------------------------------------- */

describe("Bonus Damage (712–715)", () => {
  it("sums the effects of the player's passives once (714)", () => {
    const state = buildState({ p1: { base: ["annie", "annie"] } });
    expect(bonusDamageOf(state, DEFS, "p1", DEFAULT_RULES.effectProviders)).toBe(2);
    expect(bonusDamageOf(state, DEFS, "p2", DEFAULT_RULES.effectProviders)).toBe(0);
  });
});

describe("Prevent as a replacement of dealDamage (438)", () => {
  function prevented(remaining: number | "all", turn = 1) {
    const start = buildState({ p1: { base: ["plain4"] }, p2: { base: ["plain4"] } });
    const [target] = ids(start, "p2");
    const state = produce(start, (draft) => {
      draft.replacements.push({
        id: "pv1",
        kind: "prevent",
        timestamp: 0,
        sourceId: null,
        controller: "p1",
        prevent: { target: target!, remaining, endsAfterTurn: turn },
      });
    });
    return { state, target: target! };
  }

  it("reduces the damage by the Prevent Value and spends it (438.2, 438.3)", () => {
    const { state, target } = prevented(2);
    const after = dealTo(state, target, 3);
    expect(after.cards[target]!.damage).toBe(1);
    expect(after.replacements).toEqual([]);
  });

  it("damage fully prevented is not dealt at all (438.4)", () => {
    const { state, target } = prevented(5);
    const events: GameEvent[] = [];
    const after = produce(state, (draft) => {
      dealDamage(
        draft,
        [{ unit: target, amount: 3 }],
        { source: null, responsible: "p1", rules: DEFAULT_RULES },
        events,
      );
    });
    expect(after.cards[target]!.damage).toBe(0);
    expect(events.filter((event) => event.kind === "damageDealt")).toEqual([]);
    expect(after.replacements[0]!.prevent).toMatchObject({ remaining: 2 });
  });

  it("'all' prevents every hit and never shrinks (438.3.c)", () => {
    const { state, target } = prevented("all");
    const after = dealTo(dealTo(state, target, 3), target, 9);
    expect(after.cards[target]!.damage).toBe(0);
    expect(after.replacements[0]!.prevent!.remaining).toBe("all");
  });

  it("only touches its own unit", () => {
    const { state } = prevented(5);
    const other = ids(state, "p1")[0]!;
    expect(dealTo(state, other, 3).cards[other]!.damage).toBe(3);
  });

  it("two Prevents on a unit apply one after the other", () => {
    const { state, target } = prevented(1);
    const both = produce(state, (draft) => {
      draft.replacements.push({
        id: "pv2",
        kind: "prevent",
        timestamp: 1,
        sourceId: null,
        controller: "p1",
        prevent: { target, remaining: 1 },
      });
    });
    const after = dealTo(both, target, 3);
    expect(after.cards[target]!.damage).toBe(1);
    expect(after.replacements).toEqual([]);
  });

  it("expires with its turn (317.2.c)", () => {
    const { state, target } = prevented(5, 1);
    const next = act(state, { type: "endTurn", seat: "p1" }).state;
    expect(next.replacements).toEqual([]);
    expect(dealTo(next, target, 3).cards[target]!.damage).toBe(3);
  });

  it("is visible and consistent through the projection and the hash", () => {
    const { state, target } = prevented(2);
    const view = projectState(state, "p1");
    expect(view.replacements).toHaveLength(1);
    expect(view.replacements[0]!.prevent!.remaining).toBe(2);
    void target;
    expect(hashState(state)).toBe(hashState(JSON.parse(JSON.stringify(state)) as GameState));
  });

  it("Prevent through perform works on a damage event with Bonus Damage already in it (715.4.a)", () => {
    const { state, target } = prevented(3);
    const after = produce(state, (draft: Draft<GameState>) => {
      perform(
        draft,
        {
          kind: "dealDamage",
          target,
          amount: 4,
          source: null,
          responsible: "p1",
          combat: false,
        },
        { rules: DEFAULT_RULES },
      );
    });
    expect(after.cards[target]!.damage).toBe(1);
  });
});

/* ---------------------------------------------------------------- */
/*  Attachments follow the unit (718.5.c)                           */
/* ---------------------------------------------------------------- */

describe("Attached cards go with their unit when it Moves or is recalled", () => {
  function equipped() {
    const start = buildState({ p1: { base: ["plain3", "gear"] } });
    const [unitId, gear] = ids(start, "p1");
    const state = produce(start, (draft) => {
      draft.cards[gear!]!.attachedTo = unitId;
      draft.cards[unitId!]!.attachments = [gear!];
    });
    return { state, unitId: unitId!, gear: gear! };
  }

  it("a Standard Move to a battlefield and back to the Base", () => {
    const { state, unitId, gear } = equipped();
    const target = state.battlefields[0]!.card;
    const there = act(state, {
      type: "standardMove",
      seat: "p1",
      unitIds: [unitId],
      destination: { kind: "battlefield", id: target },
    }).state;
    expect(there.battlefields[0]!.gear).toEqual([gear]);
    expect(there.players.p1.base).toEqual([]);
    const back = produce(there, (draft) => {
      moveUnits(
        draft,
        [unitId],
        { kind: "base", seat: "p1" },
        { cause: "effect", rules: DEFAULT_RULES, defs: DEFS },
      );
    });
    expect(back.players.p1.base).toEqual([unitId, gear]);
    expect(back.battlefields[0]!.gear).toEqual([]);
    expect(back.cards[gear]!.attachedTo).toBe(unitId);
  });

  it("a recall to the Base takes the attachment too (459)", () => {
    const { state, unitId, gear } = equipped();
    const at = produce(stand(state, [unitId]), (draft) => {
      moveCard(draft, gear, { zone: "battlefield", battlefield: 0, slot: "gear" });
    });
    const recalled = produce(at, (draft) => {
      perform(draft, { kind: "recall", card: unitId }, { rules: DEFAULT_RULES });
    });
    expect(recalled.players.p1.base).toEqual([unitId, gear]);
    expect(recalled.battlefields[0]!.gear).toEqual([]);
  });
});
