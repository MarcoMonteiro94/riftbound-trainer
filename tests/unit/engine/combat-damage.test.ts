import { produce, type Draft } from "immer";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RULES,
  addEffect,
  applyIntent,
  assertConservation,
  checkIntent,
  closeCombatShowdown,
  dealDamage,
  engineRules,
  InternalEngineError,
  legalIntents,
  markCleanup,
  moveCard,
  runTasks,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type CombatHook,
  type EngineRules,
  type GameEvent,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "./fixtures/build-state";

const unit = (might: number): CardDefinition => ({
  id: `t-might-${might}`,
  name: `t-might-${might}`,
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});

const DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  ...Object.fromEntries([1, 2, 3, 5].map((might) => [`t-might-${might}`, unit(might)])),
};

const m = (might: number) => `t-might-${might}`;

const ofKind = <K extends GameEvent["kind"]>(events: readonly GameEvent[], kind: K) =>
  events.filter((event): event is Extract<GameEvent, { kind: K }> => event.kind === kind);

interface Combat {
  state: GameState;
  attackers: CardInstanceId[];
  defenders: CardInstanceId[];
  bf: CardInstanceId;
}

/**
 * Forged: p1 attacks the first battlefield (controlled by p2) with units of
 * Might `attack`, p2 defends with units of Might `defend`; the Combat
 * Showdown is open with Focus on p1 and nobody passed.
 */
function combat(
  attack: number[],
  defend: number[],
  setup: (draft: Draft<GameState>, c: Omit<Combat, "state">) => void = () => {},
): Combat {
  const base = buildState({
    p1: { base: attack.map(m) },
    p2: { base: defend.map(m) },
  });
  const attackers = [...base.players.p1.base];
  const defenders = [...base.players.p2.base];
  const bf = base.battlefields[0]!.card;
  const state = produce(base, (draft) => {
    for (const id of [...attackers, ...defenders]) {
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
          ...attackers.map((id) => [id, "attacker"] as const),
          ...defenders.map((id) => [id, "defender"] as const),
        ]),
        step: "showdown",
      },
    };
    setup(draft, { attackers, defenders, bf });
  });
  assertConservation(state);
  return { state, attackers, defenders, bf };
}

const act = (state: GameState, intent: Parameters<typeof applyIntent>[1], rules?: EngineRules) =>
  applyIntent(state, intent, DEFS, rules);

/** Both players pass Focus: the Combat Showdown closes (348.1) and the Damage Step runs. */
function closeShowdown(state: GameState, rules?: EngineRules) {
  const first = act(state, { type: "passFocus", seat: "p1" }, rules);
  const second = act(first.state, { type: "passFocus", seat: "p2" }, rules);
  return second;
}

const decide = (state: GameState, seat: Seat, answer: Record<string, number>) =>
  ({ type: "decide", seat, decisionId: state.pendingDecision!.id, answer }) as const;

const damageOf = (state: GameState, ids: readonly CardInstanceId[]) =>
  ids.map((id) => state.cards[id]!.damage);

describe("Combat Damage Step: one unit each (467.2)", () => {
  it("3 vs 2: no decision, both dealt in one action, then the Resolution Step", () => {
    const resolution = vi.fn<CombatHook>();
    const rules = engineRules({ combat: { resolution } });
    const { state, attackers, defenders, bf } = combat([3], [2]);
    const { state: next, events } = closeShowdown(state, rules);

    expect(next.pendingDecision).toBeNull();
    expect(ofKind(events, "decisionRequested")).toEqual([]);
    expect(damageOf(next, defenders)).toEqual([3]);
    expect(damageOf(next, attackers)).toEqual([2]);
    // Both assignments come first, then every hit of the one Deal (467.2.c.1.a).
    const kinds = events
      .map((event) => event.kind)
      .filter((kind) => kind === "combatDamageAssigned" || kind === "damageDealt");
    expect(kinds).toEqual([
      "combatDamageAssigned",
      "combatDamageAssigned",
      "damageDealt",
      "damageDealt",
    ]);
    // Nothing happens between the hits: one Deal, no Cleanup or kill in between.
    const dealtAt = events.flatMap((event, index) => (event.kind === "damageDealt" ? [index] : []));
    expect(dealtAt[1]).toBe(dealtAt[0]! + 1);
    expect(ofKind(events, "combatDamageAssigned")).toEqual([
      {
        kind: "combatDamageAssigned",
        battlefield: bf,
        seat: "p1",
        assignments: [{ unit: defenders[0], amount: 3, excess: 1 }],
        excessDamage: 1,
      },
      {
        kind: "combatDamageAssigned",
        battlefield: bf,
        seat: "p2",
        assignments: [{ unit: attackers[0], amount: 2, excess: 0 }],
        excessDamage: 0,
      },
    ]);
    // The lethal-damaged defender is still there: no FEPR or Cleanup ran (467.3).
    expect(next.battlefields[0]!.units).toContain(defenders[0]);
    expect(next.pendingTasks).toEqual([]);
    expect(next.showdown?.combat?.step).toBe("resolution");
    expect(resolution).toHaveBeenCalledTimes(1);
    expect(resolution.mock.calls[0]![1]).toBe(bf);
  });

  it("damageDealt is Combat damage from the opposing side (418.6.c.1)", () => {
    const { state, attackers, defenders } = combat([3], [2]);
    const { events } = closeShowdown(state);
    expect(ofKind(events, "damageDealt")).toEqual([
      {
        kind: "damageDealt",
        target: defenders[0],
        amount: 3,
        source: attackers[0],
        sources: [attackers[0]],
        responsible: "p1",
        combat: true,
      },
      {
        kind: "damageDealt",
        target: attackers[0],
        amount: 2,
        source: defenders[0],
        sources: [defenders[0]],
        responsible: "p2",
        combat: true,
      },
    ]);
  });
});

describe("Combat Damage Step: assignment decisions (467.2.c)", () => {
  /** Attackers 3 + 2 (sum 5) against two defenders of Might 3 (sum 6). */
  const fiveVsTwoThrees = () => combat([3, 2], [3, 3]);

  it("asks the Attacker first, with the summed Might and the lethal still owed", () => {
    const { state, defenders } = fiveVsTwoThrees();
    const { state: next, events } = closeShowdown(state);
    const decision = next.pendingDecision!;
    expect(decision).toMatchObject({ seat: "p1", kind: "assignCombatDamage" });
    expect(decision.options).toEqual([
      {
        total: 5,
        targets: [
          { id: defenders[0], lethalRemaining: 3, priority: 0 },
          { id: defenders[1], lethalRemaining: 3, priority: 0 },
        ],
      },
    ]);
    // The Defender gets no decision before the Attacker answers.
    expect(ofKind(events, "decisionRequested").map((event) => event.seat)).toEqual(["p1"]);
    expect(ofKind(events, "combatDamageAssigned")).toEqual([]);
    expect(next.showdown?.combat?.step).toBe("damage");
  });

  it("accepts {d1: 3, d2: 2} and {d1: 2, d2: 3}; rejects {d1: 4, d2: 1} without changing the state", () => {
    const { state, defenders } = fiveVsTwoThrees();
    const asked = closeShowdown(state).state;
    const [d1, d2] = defenders as [CardInstanceId, CardInstanceId];
    for (const answer of [
      { [d1]: 3, [d2]: 2 },
      { [d1]: 2, [d2]: 3 },
    ]) {
      expect(checkIntent(asked, decide(asked, "p1", answer), DEFS).ok).toBe(true);
    }
    const over = decide(asked, "p1", { [d1]: 4, [d2]: 1 });
    const check = checkIntent(asked, over, DEFS);
    expect(check.ok).toBe(false);
    expect(!check.ok && check.error.code).toBe("invalid_intent");
    const frozen = structuredClone(asked);
    expect(() => act(asked, over)).toThrow();
    expect(asked).toEqual(frozen);
  });

  it("marks no damage until the Defender assigns; then deals all of it at once", () => {
    const resolution = vi.fn<CombatHook>();
    const rules = engineRules({ combat: { resolution } });
    const { state, attackers, defenders, bf } = fiveVsTwoThrees();
    const [d1, d2] = defenders as [CardInstanceId, CardInstanceId];
    const [a1, a2] = attackers as [CardInstanceId, CardInstanceId];

    const asked = closeShowdown(state, rules).state;
    const afterAttacker = act(asked, decide(asked, "p1", { [d1]: 2, [d2]: 3 }), rules);
    // The Attacker's assignment is public before the Defender decides.
    expect(ofKind(afterAttacker.events, "combatDamageAssigned")).toEqual([
      {
        kind: "combatDamageAssigned",
        battlefield: bf,
        seat: "p1",
        assignments: [
          { unit: d1, amount: 2, excess: 0 },
          { unit: d2, amount: 3, excess: 0 },
        ],
        excessDamage: 0,
      },
    ]);
    expect(ofKind(afterAttacker.events, "damageDealt")).toEqual([]);
    expect(damageOf(afterAttacker.state, [...attackers, ...defenders])).toEqual([0, 0, 0, 0]);
    expect(resolution).not.toHaveBeenCalled();
    const second = afterAttacker.state.pendingDecision!;
    expect(second).toMatchObject({ seat: "p2", kind: "assignCombatDamage" });
    expect(second.options).toEqual([
      {
        total: 6,
        targets: [
          { id: a1, lethalRemaining: 3, priority: 0 },
          { id: a2, lethalRemaining: 2, priority: 0 },
        ],
      },
    ]);

    const done = act(
      afterAttacker.state,
      decide(afterAttacker.state, "p2", { [a1]: 3, [a2]: 3 }),
      rules,
    );
    expect(done.state.pendingDecision).toBeNull();
    expect(damageOf(done.state, defenders)).toEqual([2, 3]);
    expect(damageOf(done.state, attackers)).toEqual([3, 3]);
    const dealt = ofKind(done.events, "damageDealt");
    expect(dealt.map((event) => [event.target, event.amount])).toEqual([
      [d1, 2],
      [d2, 3],
      [a1, 3],
      [a2, 3],
    ]);
    for (const event of dealt) {
      expect(event.combat).toBe(true);
      const opposing = attackers.includes(event.target) ? defenders : attackers;
      expect(event.sources).toEqual(opposing);
      expect(event.source).toBe(opposing[0]);
      expect(event.responsible).toBe(attackers.includes(event.target) ? "p2" : "p1");
    }
    expect(done.state.showdown?.combat?.step).toBe("resolution");
    expect(resolution).toHaveBeenCalledTimes(1);
  });

  it("legalIntents offers the canonical assignment and the other lethal order", () => {
    const { state, defenders } = fiveVsTwoThrees();
    const [d1, d2] = defenders as [CardInstanceId, CardInstanceId];
    const asked = closeShowdown(state).state;
    const intents = legalIntents(asked, "p1", DEFS).filter((intent) => intent.type === "decide");
    expect(intents.map((intent) => intent.type === "decide" && intent.answer)).toEqual([
      { [d1]: 3, [d2]: 2 },
      { [d2]: 3, [d1]: 2 },
    ]);
    for (const intent of intents) expect(checkIntent(asked, intent, DEFS).ok).toBe(true);
    expect(legalIntents(asked, "p2", DEFS).every((intent) => intent.type === "concede")).toBe(true);
  });
});

describe("Combat Damage Step: Might sums (467.2.a–b, 143.2.c)", () => {
  it("a unit with Effective Might -1 contributes 0", () => {
    // Attackers: 3 and a Might 1 unit at -1; one defender of Might 5.
    const { state, attackers, defenders } = combat([3, 1], [5], (draft, c) => {
      addEffect(draft, DEFS, {
        sourceId: c.defenders[0]!,
        target: c.attackers[1]!,
        op: { kind: "modifyMight", amount: -2 },
        duration: "thisTurn",
      });
      draft.pendingTasks = [];
    });
    const { state: next, events } = closeShowdown(state);
    // The Attacker's only target: assigned at once, 3 and not 2.
    expect(ofKind(events, "combatDamageAssigned")[0]!.assignments).toEqual([
      { unit: defenders[0], amount: 3, excess: 0 },
    ]);
    // The Defender assigns 5 among a lethal 3 and a lethal 1 (Might -1: at least 1, 142.4.b).
    expect(next.pendingDecision?.options).toEqual([
      {
        total: 5,
        targets: [
          { id: attackers[0], lethalRemaining: 3, priority: 0 },
          { id: attackers[1], lethalRemaining: 1, priority: 0 },
        ],
      },
    ]);
  });

  it("lethal still owed counts damage already marked", () => {
    const { state, attackers } = combat([3, 2], [5], (draft, c) => {
      draft.cards[c.attackers[0]!]!.damage = 2;
    });
    const next = closeShowdown(state).state;
    const [option] = next.pendingDecision!.options as [{ targets: unknown[] }];
    expect(option.targets).toEqual([
      { id: attackers[0], lethalRemaining: 1, priority: 0 },
      { id: attackers[1], lethalRemaining: 2, priority: 0 },
    ]);
  });
});

describe("Combat Damage Step: Stunned dealers (424.1.b, 424.1.c)", () => {
  const noResolution = () => engineRules({ combat: { resolution: () => {} } });

  it("a stunned defender contributes 0 to its side's total and deals no combat damage", () => {
    let defender: CardInstanceId | null = null;
    const { state, attackers, defenders } = combat([3], [2], (draft, c) => {
      const id = c.defenders[0]!;
      defender = id;
      draft.cards[id]!.stunned = true;
    });
    const { state: next, events } = closeShowdown(state, noResolution());

    expect(damageOf(next, defenders)).toEqual([3]);
    expect(damageOf(next, attackers)).toEqual([0]);
    const assigned = ofKind(events, "combatDamageAssigned");
    expect(assigned.map((event) => event.seat)).toEqual(["p1", "p2"]);
    expect(assigned[0]!.assignments).toEqual([{ unit: defender, amount: 3, excess: 1 }]);
    expect(assigned[1]!.assignments).toEqual([{ unit: attackers[0], amount: 0, excess: 0 }]);
    expect(ofKind(events, "damageDealt").map((event) => event.target)).toEqual([defender]);
  });

  it("a stunned attacker contributes 0 to its side's total and deals no combat damage", () => {
    let attacker: CardInstanceId | null = null;
    const { state, attackers, defenders } = combat([5], [2], (draft, c) => {
      const id = c.attackers[0]!;
      attacker = id;
      draft.cards[id]!.stunned = true;
    });
    const { state: next, events } = closeShowdown(state, noResolution());

    expect(damageOf(next, defenders)).toEqual([0]);
    expect(damageOf(next, attackers)).toEqual([2]);
    const assigned = ofKind(events, "combatDamageAssigned");
    expect(assigned[0]!.assignments).toEqual([{ unit: defenders[0], amount: 0, excess: 0 }]);
    expect(assigned[1]!.assignments).toEqual([{ unit: attacker, amount: 2, excess: 0 }]);
    expect(ofKind(events, "damageDealt").map((event) => event.target)).toEqual([attacker]);
  });

  it("a stunned defender's Might is left out of the assignment total and the damage sources", () => {
    const { state, attackers, defenders } = combat([2, 2], [3, 5], (draft, c) => {
      draft.cards[c.defenders[0]!]!.stunned = true;
    });
    const rules = noResolution();
    const asked = closeShowdown(state, rules).state;
    expect(asked.pendingDecision).toMatchObject({ seat: "p1", kind: "assignCombatDamage" });
    const p1Option = asked.pendingDecision!.options[0] as { total: number };
    expect(p1Option.total).toBe(4);

    const afterP1 = act(asked, decide(asked, "p1", { [defenders[1]!]: 4 }), rules);
    const p2Decision = afterP1.state.pendingDecision!;
    expect(p2Decision).toMatchObject({ seat: "p2", kind: "assignCombatDamage" });
    expect((p2Decision.options[0] as { total: number }).total).toBe(5);

    const done = act(
      afterP1.state,
      decide(afterP1.state, "p2", { [attackers[0]!]: 2, [attackers[1]!]: 3 }),
      rules,
    );
    expect(damageOf(done.state, attackers)).toEqual([2, 3]);
    expect(damageOf(done.state, defenders)).toEqual([0, 4]);
    for (const attacker of attackers) {
      const dealt = ofKind(done.events, "damageDealt").find((event) => event.target === attacker);
      expect(dealt?.sources).toEqual([defenders[1]]);
    }
  });

  it("a stunned defender survives below its full Might and deals 0 back", () => {
    const { state, attackers, defenders } = combat([2], [5], (draft, c) => {
      draft.cards[c.defenders[0]!]!.stunned = true;
    });
    const rules = noResolution();
    const { state: next, events } = closeShowdown(state, rules);
    expect(ofKind(events, "unitKilled")).toEqual([]);
    expect(damageOf(next, defenders)).toEqual([2]);
    expect(damageOf(next, attackers)).toEqual([0]);
  });

  it("a stunned defender dies with damage equal to its full Might (424.1.c)", () => {
    const { state, attackers, defenders } = combat([3], [2], (draft, c) => {
      draft.cards[c.defenders[0]!]!.stunned = true;
    });
    const { state: next, events } = closeShowdown(state);
    const killed = ofKind(events, "unitKilled");
    expect(killed.map((event) => event.unit)).toEqual([defenders[0]]);
    expect(next.battlefields[0]!.units).toEqual(attackers);
    expect(next.players.p2.trash).toContain(killed[0]!.trashId);
  });

  it("a normal defender is unchanged", () => {
    const { state, attackers, defenders } = combat([3], [2]);
    const { state: next } = closeShowdown(state, noResolution());
    expect(damageOf(next, defenders)).toEqual([3]);
    expect(damageOf(next, attackers)).toEqual([2]);
  });
});

describe("Combat Damage Step: 467.1 and 467.3", () => {
  /** Run `closeCombatShowdown` on a forged state, as the passFocus reducer would. */
  function closeForged(
    state: GameState,
    forge: (draft: Draft<GameState>) => void,
    rules: EngineRules,
  ) {
    const events: GameEvent[] = [];
    const next = produce(state, (draft) => {
      forge(draft);
      draft.showdown!.focus = null;
      closeCombatShowdown(draft, { defs: DEFS, events, rules });
    });
    return { state: next, events };
  }

  it("every Defender left before the step: no assignment, no damage, straight to resolution", () => {
    const resolution = vi.fn<CombatHook>();
    const rules = engineRules({ combat: { resolution } });
    const { state, attackers, defenders } = combat([3], [2]);
    const { state: next, events } = closeForged(
      state,
      (draft) => {
        moveCard(draft, defenders[0]!, { zone: "base", seat: "p2" });
        delete (draft.showdown!.combat!.designations as Record<string, unknown>)[defenders[0]!];
      },
      rules,
    );
    expect(next.pendingDecision).toBeNull();
    expect(ofKind(events, "combatDamageAssigned")).toEqual([]);
    expect(ofKind(events, "damageDealt")).toEqual([]);
    expect(damageOf(next, [...attackers, ...defenders])).toEqual([0, 0]);
    expect(next.showdown?.combat?.step).toBe("resolution");
    expect(resolution).toHaveBeenCalledTimes(1);
  });

  it("cancels the Outstanding Tasks and calls the Resolution Step once", () => {
    const resolution = vi.fn<CombatHook>();
    const rules = engineRules({ combat: { resolution } });
    const { state } = combat([3], [2]);
    const { state: next } = closeForged(
      state,
      (draft) => {
        markCleanup(draft, "boardChange");
        expect(draft.pendingTasks).toHaveLength(1);
      },
      rules,
    );
    expect(next.pendingTasks).toEqual([]);
    expect(resolution).toHaveBeenCalledTimes(1);
  });

  it("closing the Combat Showdown marks no Cleanup, also while a decision is pending", () => {
    const { state, attackers, defenders } = combat([3, 2], [3, 3]);
    const asked = closeShowdown(state).state;
    expect(asked.pendingDecision).not.toBeNull();
    expect(asked.pendingTasks).toEqual([]);
    const a = act(asked, decide(asked, "p1", { [defenders[0]!]: 3, [defenders[1]!]: 2 })).state;
    const done = act(a, decide(a, "p2", { [attackers[0]!]: 3, [attackers[1]!]: 3 })).state;
    expect(done.pendingTasks).toEqual([]);
  });
});

describe("Kill attribution of Combat damage (429.5.c.2)", () => {
  it("a unit killed by Combat damage is attributed to every opposing unit", () => {
    const { state, attackers, defenders } = combat([3, 2], [1]);
    // No Resolution Step: the Cleanups below are run by hand.
    const rules = engineRules({ combat: { resolution: () => {} } });
    const asked = closeShowdown(state, rules).state;
    const dealt = act(asked, decide(asked, "p2", { [attackers[0]!]: 1 }), rules).state;
    expect(dealt.cards[defenders[0]!]!.lastDamage).toEqual({
      source: attackers[0],
      sources: attackers,
      responsible: "p1",
      combat: true,
    });
    const killedIn = (special: "combat" | undefined) => {
      const events: GameEvent[] = [];
      produce(dealt, (draft) => {
        markCleanup(draft, "cleanupChanged", special ? { special } : {});
        events.push(...runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES }));
      });
      return ofKind(events, "unitKilled").find((e) => e.unit === defenders[0]);
    };
    // The Combat Cleanup (468.1): every source is attributed the kill.
    expect(killedIn("combat")).toMatchObject({
      cause: "lethal",
      attributedTo: attackers[0],
      attributedToAll: attackers,
    });
    // Any other Cleanup: the source of the last damage only (429.5.c).
    const other = killedIn(undefined)!;
    expect(other.attributedTo).toBe(attackers[0]);
    expect(other).not.toHaveProperty("attributedToAll");
  });
});

describe("dealDamage with per-hit origins (418.6.c.1)", () => {
  const { state, attackers, defenders } = combat([3], [2]);

  it("rejects a hit with no source", () => {
    expect(() =>
      produce(state, (draft) => {
        dealDamage(
          draft,
          [{ unit: defenders[0]!, amount: 1, from: { sources: [], responsible: "p1" } }],
          { source: null, responsible: "p1", combat: true, rules: DEFAULT_RULES },
        );
      }),
    ).toThrow(InternalEngineError);
  });

  it("rejects two hits on one unit from different origins, merges equal ones", () => {
    const from = { sources: attackers, responsible: "p1" as const };
    expect(() =>
      produce(state, (draft) => {
        dealDamage(
          draft,
          [
            { unit: defenders[0]!, amount: 1, from },
            { unit: defenders[0]!, amount: 1 },
          ],
          { source: null, responsible: "p2", rules: DEFAULT_RULES },
        );
      }),
    ).toThrow(InternalEngineError);
    const events: GameEvent[] = [];
    const next = produce(state, (draft) => {
      dealDamage(
        draft,
        [
          { unit: defenders[0]!, amount: 1, from },
          { unit: defenders[0]!, amount: 2, from: { ...from, sources: [...attackers] } },
        ],
        { source: null, responsible: "p2", combat: true, rules: DEFAULT_RULES },
        events,
      );
    });
    expect(next.cards[defenders[0]!]!.damage).toBe(3);
    expect(ofKind(events, "damageDealt")).toHaveLength(1);
  });
});
