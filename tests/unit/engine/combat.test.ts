import { produce, type Draft } from "immer";
import { describe, expect, it, vi } from "vitest";
import {
  applyIntent,
  assertConservation,
  changeController,
  cleanup,
  DEFAULT_RULES,
  engineRules,
  markCleanup,
  moveCard,
  moveUnits,
  placeUnit,
  runTasks,
  settleChain,
  type CardDefinitionMap,
  type CardInstanceId,
  type CombatHook,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "./fixtures/build-state";

/** The deck definitions plus a unit with Action timing (playable in a Showdown, 308.1.a). */
const DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  "t-action-unit": {
    id: "t-action-unit",
    name: "t-action-unit",
    type: "unit",
    domains: ["body"],
    energyCost: 0,
    powerCost: [],
    might: 2,
    timing: "action",
    tags: [],
  },
};

function start(): GameState {
  return buildState({
    p1: { base: ["a-unit-1", "a-unit-2", "a-unit-3"], hand: ["a-reaction"] },
    p2: { base: ["b-unit-1", "b-unit-3", "b-unit-4"], hand: ["t-action-unit"] },
  });
}

const bf = (state: GameState, index = 0): CardInstanceId => state.battlefields[index]!.card;

function unitsInBase(state: GameState, seat: Seat): CardInstanceId[] {
  return state.players[seat].base.filter((id) => DEFS[state.cards[id]!.defId]!.type === "unit");
}

/** Change the state as an effect would, then run the Tasks and FEPR like `applyIntent`. */
function effect(
  state: GameState,
  fn: (draft: Draft<GameState>) => void,
  rules: EngineRules = DEFAULT_RULES,
): { state: GameState; events: GameEvent[] } {
  let events: GameEvent[] = [];
  const next = produce(state, (draft) => {
    fn(draft);
    events = settleChain(draft, { defs: DEFS, rules });
  });
  assertConservation(next);
  return { state: next, events };
}

const at = (draft: Draft<GameState>, index = 0) =>
  ({ kind: "battlefield", id: draft.battlefields[index]!.card }) as const;

/** Forged: `seat` already controls battlefield `index` with `units` there (no Contested). */
function controlledBy(state: GameState, seat: Seat, units: CardInstanceId[], index = 0) {
  return produce(state, (draft) => {
    for (const unit of units) {
      moveCard(draft, unit, { zone: "battlefield", battlefield: index, slot: "units" });
    }
    draft.battlefields[index]!.controller = seat;
  });
}

/** Forged recall: `unit` goes back to its controller's Base (not a Move, 460). */
function recall(draft: Draft<GameState>, unit: CardInstanceId) {
  moveCard(draft, unit, { zone: "base", seat: draft.cards[unit]!.controller });
  markCleanup(draft, "boardChange");
}

function act(state: GameState, intent: IntentInput, rules: EngineRules = DEFAULT_RULES) {
  return applyIntent(state, intent, DEFS, rules);
}

const passFocus = (state: GameState, seat: Seat, rules?: EngineRules) =>
  act(state, { type: "passFocus", seat }, rules);

/** p2 controls the first battlefield with one unit; p1 moves a unit there. */
function inCombat(rules: EngineRules = DEFAULT_RULES) {
  const s0 = start();
  const defender = unitsInBase(s0, "p2")[0]!;
  const attacker = unitsInBase(s0, "p1")[0]!;
  const s1 = controlledBy(s0, "p2", [defender]);
  const { state, events } = effect(s1, (draft) => placeUnit(draft, attacker, at(draft)), rules);
  return { state, events, attacker, defender };
}

describe("Starting a Combat (323.8, 323.12, 462–464, 466.2)", () => {
  it("p1 moving to a battlefield p2 holds with a unit starts a Combat with p1 attacking", () => {
    const { state, events, attacker, defender } = inCombat();
    const battlefield = bf(state);
    expect(state.showdown).toEqual({
      battlefield,
      kind: "combat",
      focus: "p1",
      focusPasses: [],
      united: [],
      combat: {
        attacker: "p1",
        defender: "p2",
        designations: { [attacker]: "attacker", [defender]: "defender" },
        step: "showdown",
      },
    });
    expect(state.chain.priority).toBe("p1");
    expect(state.battlefields[0]!.staged).toEqual({ showdown: false, combat: false });
    expect(state.battlefields[0]!.controller).toBe("p2");
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
    expect(state.pendingDecision).toBeNull();
    expect(events).toContainEqual({ kind: "combatStaged", battlefield });
    expect(events).toContainEqual({ kind: "showdownStarted", battlefield, focus: "p1" });
    expect(events).toContainEqual({
      kind: "combatStarted",
      battlefield,
      attacker: "p1",
      defender: "p2",
    });
  });

  it("calls the start and designated hooks in the order of 466.2, once", () => {
    const calls: string[] = [];
    const hook =
      (name: string): CombatHook =>
      (draft, battlefield) => {
        const combat = draft.showdown!.combat!;
        calls.push(`${name}:${battlefield}:${Object.keys(combat.designations).length}`);
      };
    const rules = engineRules({ combat: { start: hook("start"), designated: hook("designated") } });
    const { state } = inCombat(rules);
    // Start of combat before the designations (466.2.b), the designated hook after (466.2.d).
    expect(calls).toEqual([`start:${bf(state)}:0`, `designated:${bf(state)}:2`]);
  });

  it("a Combat Staged while the chain is open starts only once the state is Neutral Open", () => {
    const s0 = start();
    const defender = unitsInBase(s0, "p2")[0]!;
    const attacker = unitsInBase(s0, "p1")[0]!;
    let state = controlledBy(s0, "p2", [defender]);
    const reaction = state.players.p1.hand[0]!;
    state = act(state, { type: "playCard", seat: "p1", cardId: reaction }).state;
    state = effect(state, (draft) => placeUnit(draft, attacker, at(draft))).state;
    expect(state.battlefields[0]!.staged.combat).toBe(true);
    expect(state.showdown).toBeNull();
    state = act(state, { type: "passPriority", seat: "p1" }).state;
    state = act(state, { type: "passPriority", seat: "p2" }).state;
    expect(state.showdown?.kind).toBe("combat");
    expect(state.showdown?.combat?.attacker).toBe("p1");
  });
});

describe("A Showdown becomes a Combat Showdown (323.13, 462.1, 466.2.c.1.b)", () => {
  /**
   * p1 moves to an empty battlefield: a Non-Combat Showdown, Focus on p1. Then
   * (forged) p2 controls it, as when p2's units left after the Showdown began
   * (190.4.b), so p2 may play a unit there (355.2.a).
   */
  function inShowdown() {
    const s0 = start();
    const unit = unitsInBase(s0, "p1")[0]!;
    const state = effect(s0, (draft) => placeUnit(draft, unit, at(draft))).state;
    return produce(state, (draft) => {
      draft.battlefields[0]!.controller = "p2";
    });
  }

  it("a forged arrival of p2 keeps Focus with whoever held it (p2), with p1 attacking", () => {
    let state = inShowdown();
    expect(state.showdown).toMatchObject({ kind: "nonCombat", focus: "p1" });
    state = passFocus(state, "p1").state;
    expect(state.showdown?.focus).toBe("p2");
    const p2Unit = unitsInBase(state, "p2")[0]!;
    const { state: after, events } = effect(state, (draft) => placeUnit(draft, p2Unit, at(draft)));
    expect(after.showdown?.kind).toBe("combat");
    expect(after.showdown?.focus).toBe("p2");
    // p1's pass came before the Combat: it does not count toward closing it (347.2.a).
    expect(after.showdown?.focusPasses).toEqual([]);
    expect(after.showdown?.combat).toMatchObject({
      attacker: "p1",
      defender: "p2",
      step: "showdown",
    });
    expect(after.showdown?.combat?.designations[p2Unit]).toBe("defender");
    expect(after.chain.priority).toBe("p2");
    expect(after.battlefields[0]!.staged).toEqual({ showdown: false, combat: false });
    const once = passFocus(after, "p2").state;
    expect(once.showdown?.combat?.step).toBe("showdown");
    expect(once.showdown?.focus).toBe("p1");
    // The Showdown was already ongoing: no new one starts (466.2).
    expect(events.map((e) => e.kind)).not.toContain("showdownStarted");
    expect(events).toContainEqual({
      kind: "combatStarted",
      battlefield: bf(after),
      attacker: "p1",
      defender: "p2",
    });
  });

  it("p2 playing an Action unit to the battlefield turns the Showdown into a Combat Showdown", () => {
    let state = inShowdown();
    state = passFocus(state, "p1").state;
    const card = state.players.p2.hand[0]!;
    state = act(state, {
      type: "playCard",
      seat: "p2",
      cardId: card,
      location: { kind: "battlefield", id: bf(state) },
    }).state;
    // A unit resolves at once (337.2); the chain closing passed Focus from p2 to
    // p1 (346) before the Cleanup that turned the Showdown.
    const focusBefore = "p1";
    expect(state.chain.items).toHaveLength(0);
    expect(state.showdown?.kind).toBe("combat");
    expect(state.showdown?.focus).toBe(focusBefore);
    expect(state.showdown?.combat?.attacker).toBe("p1");
    const played = state.battlefields[0]!.units.find((id) => state.cards[id]!.controller === "p2");
    expect(state.showdown?.combat?.designations[played!]).toBe("defender");
  });
});

describe("Designations during the Combat (323.2, 466.2.c.3.a)", () => {
  it("a unit arriving gets its controller's designation; one leaving or dying loses it", () => {
    const combat = inCombat();
    let state = combat.state;
    const { attacker, defender } = combat;
    const [newDefender, otherDefender] = unitsInBase(state, "p2");
    state = effect(state, (draft) => {
      placeUnit(draft, newDefender!, at(draft));
      placeUnit(draft, otherDefender!, at(draft));
    }).state;
    expect(state.showdown?.combat?.designations[newDefender!]).toBe("defender");
    expect(state.showdown?.combat?.designations[otherDefender!]).toBe("defender");

    state = effect(state, (draft) => recall(draft, attacker)).state;
    expect(state.players.p1.base).toContain(attacker);
    expect(state.showdown?.combat?.designations).not.toHaveProperty(attacker);

    state = effect(state, (draft) => {
      draft.cards[otherDefender!]!.damage = 10;
      markCleanup(draft, "statusChange");
    }).state;
    expect(state.cards).not.toHaveProperty(otherDefender!);
    expect(state.showdown?.combat?.designations).toEqual({
      [defender]: "defender",
      [newDefender!]: "defender",
    });
  });

  it("a designated unit that Moves away loses it; one that changes controller takes the new one", () => {
    const combat = inCombat();
    let state = combat.state;
    const { attacker, defender } = combat;
    const extra = unitsInBase(state, "p1")[0]!;
    state = effect(state, (draft) => placeUnit(draft, extra, at(draft))).state;
    expect(state.showdown?.combat?.designations[extra]).toBe("attacker");

    // A Move to another battlefield (447): the unit keeps its id but leaves (323.2.c).
    state = effect(state, (draft) => {
      moveUnits(draft, [extra], at(draft, 1), { cause: "effect" });
    }).state;
    expect(state.battlefields[1]!.units).toContain(extra);
    expect(state.showdown?.combat?.designations).not.toHaveProperty(extra);

    // p1 takes control of the Defender (191): it becomes an Attacker (323.2.b).
    state = effect(state, (draft) => {
      changeController(draft, defender, "p1");
    }).state;
    expect(state.showdown?.combat?.designations).toEqual({
      [attacker]: "attacker",
      [defender]: "attacker",
    });
  });

  it("a unit with the opposite designation of its controller gets its controller's (323.2.b)", () => {
    const { state, attacker } = inCombat();
    const next = produce(state, (draft) => {
      (draft.showdown!.combat!.designations as Record<string, string>)[attacker] = "defender";
      const changed = cleanup(draft, { defs: DEFS, events: [], rules: DEFAULT_RULES });
      expect(changed).toBe(true);
    });
    expect(next.showdown?.combat?.designations[attacker]).toBe("attacker");
  });
});

describe("A Staged Combat that stops being Staged (323.9, 463.2)", () => {
  it("the defender leaves before it opens: the Combat unstages and a Non-Combat Showdown starts", () => {
    const s0 = start();
    const defender = unitsInBase(s0, "p2")[0]!;
    const attacker = unitsInBase(s0, "p1")[0]!;
    let state = controlledBy(s0, "p2", [defender]);
    const reaction = state.players.p1.hand[0]!;
    state = act(state, { type: "playCard", seat: "p1", cardId: reaction }).state;
    state = effect(state, (draft) => placeUnit(draft, attacker, at(draft))).state;
    expect(state.battlefields[0]!.staged).toEqual({ showdown: true, combat: true });

    state = effect(state, (draft) => recall(draft, defender)).state;
    expect(state.battlefields[0]!.staged).toEqual({ showdown: true, combat: false });

    state = act(state, { type: "passPriority", seat: "p1" }).state;
    state = act(state, { type: "passPriority", seat: "p2" }).state;
    expect(state.showdown).toMatchObject({ kind: "nonCombat", focus: "p1", combat: null });
  });
});

describe("Two Combats Staged (323.12, 463.1)", () => {
  /** Forged end of a Combat: the Attackers go home and the Combat is over. */
  const endCombat: CombatHook = (draft, battlefield) => {
    const bfState = draft.battlefields.find((b) => b.card === battlefield)!;
    const combat = draft.showdown!.combat!;
    for (const unit of [...bfState.units]) {
      if (draft.cards[unit]!.controller === combat.attacker) recall(draft, unit);
    }
    bfState.contestedBy = null;
    draft.showdown = null;
  };

  it("the Turn Player chooses one; the other starts after the first ends", () => {
    const damage = vi.fn(endCombat);
    const startHook = vi.fn<CombatHook>();
    const designated = vi.fn<CombatHook>();
    const rules = engineRules({ combat: { damage, start: startHook, designated } });
    const s0 = start();
    const [d0, d1] = unitsInBase(s0, "p2");
    const [a0, a1] = unitsInBase(s0, "p1");
    let state = controlledBy(controlledBy(s0, "p2", [d0!], 0), "p2", [d1!], 1);
    state = effect(
      state,
      (draft) => {
        placeUnit(draft, a0!, at(draft, 0));
        placeUnit(draft, a1!, at(draft, 1));
      },
      rules,
    ).state;
    expect(state.showdown).toBeNull();
    expect(state.battlefields.map((b) => b.staged.combat)).toEqual([true, true]);
    const decision = state.pendingDecision!;
    expect(decision).toMatchObject({ seat: "p1", kind: "chooseBattlefield" });
    expect(decision.options).toEqual([bf(state, 0), bf(state, 1)]);
    expect(state.chain.priority).toBeNull();

    state = act(
      state,
      { type: "decide", seat: "p1", decisionId: decision.id, answer: bf(state, 1) },
      rules,
    ).state;
    expect(state.showdown?.battlefield).toBe(bf(state, 1));
    expect(state.showdown?.kind).toBe("combat");
    expect(state.battlefields[0]!.staged.combat).toBe(true);
    // The hooks of the call's rules run through the `decide` path too.
    expect(startHook).toHaveBeenCalledTimes(1);
    expect(designated).toHaveBeenCalledTimes(1);
    expect(designated.mock.calls[0]![1]).toBe(bf(state, 1));

    state = passFocus(state, "p1", rules).state;
    const ended = passFocus(state, "p2", rules);
    state = ended.state;
    expect(damage).toHaveBeenCalledTimes(1);
    expect(state.showdown?.battlefield).toBe(bf(state, 0));
    expect(state.showdown?.kind).toBe("combat");
    expect(state.showdown?.focus).toBe("p1");
    expect(state.pendingDecision).toBeNull();
    expect(ended.events).toContainEqual({
      kind: "combatStarted",
      battlefield: bf(state, 0),
      attacker: "p1",
      defender: "p2",
    });
  });
});

describe("The Combat Showdown closes (348.1)", () => {
  it("both players pass Focus: the step becomes damage and the damage hook runs once", () => {
    const damage = vi.fn<CombatHook>();
    const rules = engineRules({ combat: { damage } });
    let { state } = inCombat(rules);
    state = passFocus(state, "p1", rules).state;
    expect(state.showdown?.combat?.step).toBe("showdown");
    expect(damage).not.toHaveBeenCalled();
    state = passFocus(state, "p2", rules).state;
    expect(damage).toHaveBeenCalledTimes(1);
    expect(damage.mock.calls[0]![1]).toBe(bf(state));
    expect(state.showdown?.kind).toBe("combat");
    expect(state.showdown?.combat?.step).toBe("damage");
    // The Showdown closed: nobody holds Focus (348).
    expect(state.showdown?.focus).toBeNull();
  });
});

describe("Control and Contested during the Combat (323.5, 323.10, 190.3.b, 190.4.b)", () => {
  it("the battlefield keeps its controller and Contested even with no units of the controller", () => {
    const combat = inCombat();
    let state = combat.state;
    const { defender } = combat;
    state = effect(state, (draft) => recall(draft, defender)).state;
    expect(state.battlefields[0]!.units.some((id) => state.cards[id]!.controller === "p2")).toBe(
      false,
    );
    expect(state.battlefields[0]!.controller).toBe("p2");
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
    expect(state.showdown?.kind).toBe("combat");
  });
});

describe("Combat Special Cleanup: recall the Attackers (468.1.a.2)", () => {
  function combatCleanup(state: GameState) {
    const events: GameEvent[] = [];
    const next = produce(state, (draft) => {
      draft.pendingTasks.push({ kind: "cleanup", special: "combat", reasons: ["cleanupChanged"] });
      events.push(...runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES }));
    });
    assertConservation(next);
    return { state: next, events };
  }

  it("recalls the Attackers when Defenders are still present", () => {
    const { state, attacker } = inCombat();
    const { state: next, events } = combatCleanup(state);
    expect(next.players.p1.base).toContain(attacker);
    expect(next.battlefields[0]!.units).not.toContain(attacker);
    expect(next.showdown?.combat?.designations).not.toHaveProperty(attacker);
    expect(events).toContainEqual({ kind: "recalled", card: attacker, seat: "p1" });
  });

  it("recalls nothing when no Defender is left", () => {
    const combat = inCombat();
    let state = combat.state;
    const { attacker, defender } = combat;
    state = effect(state, (draft) => recall(draft, defender)).state;
    const { state: next } = combatCleanup(state);
    expect(next.battlefields[0]!.units).toContain(attacker);
  });
});

describe("EngineRules: combat hooks (#47)", () => {
  it("has the five hooks and merges a partial override", () => {
    expect(Object.keys(DEFAULT_RULES.combat).sort()).toEqual([
      "damage",
      "designated",
      "end",
      "resolution",
      "start",
    ]);
    const damage: CombatHook = () => {};
    const rules = engineRules({ combat: { damage } });
    expect(rules.combat.damage).toBe(damage);
    expect(rules.combat.start).toBe(DEFAULT_RULES.combat.start);
    const unset = engineRules({ combat: { damage: undefined } });
    expect(unset.combat.damage).toBe(DEFAULT_RULES.combat.damage);
  });
});
