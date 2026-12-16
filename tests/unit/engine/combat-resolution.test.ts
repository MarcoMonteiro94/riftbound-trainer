import { produce, type Draft } from "immer";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addEffect,
  applyIntent,
  assertConservation,
  COMBAT_CLEANUP_STEPS,
  combatResolutionStep,
  DEFAULT_RULES,
  engineRules,
  moveCard,
  pushPending,
  settleChain,
  type CardDefinition,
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

const act = (state: GameState, intent: IntentInput, rules: EngineRules = DEFAULT_RULES) => {
  const result = applyIntent(state, intent, DEFS, rules);
  assertConservation(result.state);
  return result;
};

interface Flow {
  /** The state before the move: p2 controls the first battlefield with its units there. */
  before: GameState;
  attackers: CardInstanceId[];
  defenders: CardInstanceId[];
  bf: CardInstanceId;
}

/** p2 controls the first battlefield with units of Might `defend`; p1 has `attack` in its Base. */
function setup(
  attack: number[],
  defend: number[],
  forge: (draft: Draft<GameState>) => void = () => {},
): Flow {
  const base = buildState({ p1: { base: attack.map(m) }, p2: { base: defend.map(m) } });
  const attackers = [...base.players.p1.base];
  const defenders = [...base.players.p2.base];
  const bf = base.battlefields[0]!.card;
  const before = produce(base, (draft) => {
    for (const id of defenders) {
      moveCard(draft, id, { zone: "battlefield", battlefield: 0, slot: "units" });
    }
    draft.battlefields[0]!.controller = "p2";
    forge(draft);
  });
  assertConservation(before);
  return { before, attackers, defenders, bf };
}

/**
 * The full flow: p1 Standard Moves every attacker to the battlefield (a
 * Combat opens), then both players pass Focus (348.1) and the Damage and
 * Resolution Steps run. Every unit here has a single legal assignment.
 */
function fight(flow: Flow, rules: EngineRules = DEFAULT_RULES) {
  const moved = act(
    flow.before,
    {
      type: "standardMove",
      seat: "p1",
      unitIds: flow.attackers,
      destination: { kind: "battlefield", id: flow.bf },
    },
    rules,
  );
  expect(moved.state.showdown?.kind).toBe("combat");
  const p1 = act(moved.state, { type: "passFocus", seat: "p1" }, rules);
  const p2 = act(p1.state, { type: "passFocus", seat: "p2" }, rules);
  return { state: p2.state, events: p2.events };
}

/**
 * A Combat forged at the start of its Resolution Step (468), with `attack`
 * and `defend` units at the first battlefield (controlled by p2) and the
 * damage of `damaged` already marked; then the Resolution Step runs.
 */
function resolveForged(
  attack: number[],
  defend: number[],
  forge: (draft: Draft<GameState>, ids: { a: CardInstanceId[]; d: CardInstanceId[] }) => void,
  rules: EngineRules = DEFAULT_RULES,
) {
  const base = buildState({ p1: { base: attack.map(m) }, p2: { base: defend.map(m) } });
  const a = [...base.players.p1.base];
  const d = [...base.players.p2.base];
  const bf = base.battlefields[0]!.card;
  let events: GameEvent[] = [];
  const state = produce(base, (draft) => {
    for (const id of [...a, ...d]) {
      moveCard(draft, id, { zone: "battlefield", battlefield: 0, slot: "units" });
    }
    const field = draft.battlefields[0]!;
    field.controller = "p2";
    field.contestedBy = "p1";
    draft.chain.priority = null;
    draft.showdown = {
      battlefield: bf,
      kind: "combat",
      focus: null,
      focusPasses: [],
      combat: {
        attacker: "p1",
        defender: "p2",
        designations: Object.fromEntries([
          ...a.map((id) => [id, "attacker"] as const),
          ...d.map((id) => [id, "defender"] as const),
        ]),
        step: "resolution",
      },
    };
    forge(draft, { a, d });
    draft.pendingTasks = [];
    combatResolutionStep(draft, bf, { defs: DEFS, events, rules });
    events = [...events, ...settleChain(draft, { defs: DEFS, rules })];
  });
  assertConservation(state);
  return { state, events, a, d, bf };
}

const neutralOpen = (state: GameState, priority: Seat) => {
  expect(state.showdown).toBeNull();
  expect(state.chain.items).toEqual([]);
  expect(state.pendingTasks).toEqual([]);
  expect(state.pendingDecision).toBeNull();
  expect(state.chain.priority).toBe(priority);
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Resolution Step: full flow from standardMove (468)", () => {
  it("3 vs 2: the defender dies, p1 wins, heals, Conquers and the state is Neutral Open", () => {
    const flow = setup([3], [2]);
    const { state, events } = fight(flow);
    const [attacker] = flow.attackers;
    const [defender] = flow.defenders;
    const field = state.battlefields[0]!;

    expect(field.units).toEqual([attacker]);
    expect(state.players.p2.base).not.toContain(defender);
    // 468.1.a.1: healed in the Combat Cleanup.
    expect(state.cards[attacker!]!.damage).toBe(0);
    expect(ofKind(events, "combatEnded")).toEqual([
      {
        kind: "combatEnded",
        battlefield: flow.bf,
        result: { winner: "p1", loser: "p2" },
        excessDamage: { p1: 1, p2: 0 },
      },
    ]);
    // 468.5: p1 establishes control and Conquers (471.1).
    expect(field.controller).toBe("p1");
    expect(ofKind(events, "controlEstablished")).toEqual([
      { kind: "controlEstablished", battlefield: flow.bf, seat: "p1" },
    ]);
    expect(ofKind(events, "scored")).toEqual([
      { kind: "scored", seat: "p1", battlefield: flow.bf, method: "conquer" },
    ]);
    expect(state.players.p1.points).toBe(flow.before.players.p1.points + 1);
    // 468.5.a, 468.7.a.
    expect(field.contestedBy).toBeNull();
    expect(field.staged).toEqual({ showdown: false, combat: false });
    neutralOpen(state, "p1");
  });

  it("orders the steps: Combat Cleanup (kill, heal), result, control, end", () => {
    const flow = setup([3], [2]);
    const { events } = fight(flow);
    const kinds = events
      .map((event) => event.kind)
      .filter((kind) =>
        ["unitKilled", "unitsHealed", "controlEstablished", "combatEnded"].includes(kind),
      );
    expect(kinds).toEqual(["unitKilled", "unitsHealed", "controlEstablished", "combatEnded"]);
    expect(ofKind(events, "cleanup")[0]).toMatchObject({ special: "combat" });
  });

  it("2 vs 3: the attacker dies; p2 wins and keeps control without a Conquer", () => {
    const flow = setup([2], [3]);
    const { state, events } = fight(flow);
    const field = state.battlefields[0]!;
    expect(field.units).toEqual(flow.defenders);
    expect(state.cards[flow.defenders[0]!]!.damage).toBe(0);
    expect(ofKind(events, "combatEnded")[0]!.result).toEqual({ winner: "p2", loser: "p1" });
    expect(field.controller).toBe("p2");
    expect(ofKind(events, "controlEstablished")).toEqual([]);
    expect(ofKind(events, "scored")).toEqual([]);
    expect(state.players.p2.points).toBe(flow.before.players.p2.points);
    expect(field.contestedBy).toBeNull();
    neutralOpen(state, "p1");
  });

  it("3 vs 3: both die; the battlefield is left uncontrolled (468.5.b) and nobody scores", () => {
    const flow = setup([3], [3]);
    const { state, events } = fight(flow);
    const field = state.battlefields[0]!;
    expect(field.units).toEqual([]);
    expect(ofKind(events, "combatEnded")[0]!.result).toBe("noResult");
    expect(field.controller).toBeNull();
    expect(ofKind(events, "battlefieldControlLost")).toEqual([
      { kind: "battlefieldControlLost", battlefield: flow.bf, seat: "p2" },
    ]);
    expect(ofKind(events, "scored")).toEqual([]);
    expect(state.players.p1.points).toBe(flow.before.players.p1.points);
    expect(state.players.p2.points).toBe(flow.before.players.p2.points);
    expect(field.contestedBy).toBeNull();
    neutralOpen(state, "p1");
  });

  it("removes p2's Hidden card when p1 establishes control, before the Combat ends (468.5.c)", () => {
    let hidden: CardInstanceId | undefined;
    const flow = setup([3], [2], (draft) => {
      const card = draft.players.p2.mainDeck[0]!;
      hidden = moveCard(draft, card, { zone: "facedown", battlefield: 0 }, { controller: "p2" });
    });
    expect(flow.before.battlefields[0]!.facedown).toBe(hidden);
    const { state, events } = fight(flow);
    expect(state.battlefields[0]!.facedown).toBeNull();
    const kinds = events.map((event) => event.kind);
    expect(kinds.indexOf("hiddenRemoved")).toBeGreaterThan(kinds.indexOf("controlEstablished"));
    expect(kinds.indexOf("hiddenRemoved")).toBeLessThan(kinds.indexOf("combatEnded"));
    expect(ofKind(events, "hiddenRemoved")[0]).toMatchObject({ battlefield: flow.bf, owner: "p2" });
  });

  it("unitKilled of the Combat Cleanup is attributed to the opposing units (429.5.c.2)", () => {
    const flow = setup([3], [3]);
    const { events } = fight(flow);
    const killed = ofKind(events, "unitKilled");
    expect(killed).toHaveLength(2);
    const ofUnit = (id: CardInstanceId) => killed.find((event) => event.unit === id)!;
    expect(ofUnit(flow.attackers[0]!).attributedTo).toBe(flow.defenders[0]);
    expect(ofUnit(flow.defenders[0]!).attributedTo).toBe(flow.attackers[0]);
  });

  it("with two attackers, the kill is attributed to both (attributedToAll)", () => {
    const flow = setup([3, 2], [1]);
    const asked = fight(flow).state;
    // p2 assigns its 1 damage among two attackers (467.2.c).
    const { state, events } = act(asked, {
      type: "decide",
      seat: "p2",
      decisionId: asked.pendingDecision!.id,
      answer: { [flow.attackers[0]!]: 1 },
    });
    const [killed] = ofKind(events, "unitKilled").filter(
      (event) => event.unit === flow.defenders[0],
    );
    expect(killed!.attributedTo).toBe(flow.attackers[0]);
    expect(killed!.attributedToAll).toEqual(flow.attackers);
    expect(state.battlefields[0]!.controller).toBe("p1");
  });

  it("the Conquer that gives the 8th point ends the game in the next Cleanup; nothing else runs", () => {
    const flow = setup([3], [2], (draft) => {
      draft.players.p1.points = draft.victoryScore - 1;
      // p1 Held the other battlefield this turn: the Conquer may give the Final Point (473.1.b.1).
      draft.scoredThisTurn.p1.push(draft.battlefields[1]!.card);
    });
    const end = vi.fn<CombatHook>();
    const { state, events } = fight(flow, engineRules({ combat: { end } }));
    expect(state.players.p1.points).toBe(state.victoryScore);
    expect(state.status).toEqual({ kind: "finished", winner: "p1", reason: "victory" });
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner: "p1", reason: "victory" });
    // 196: the end of the Combat (468.7) does not happen.
    expect(ofKind(events, "combatEnded")).toEqual([]);
    expect(end).not.toHaveBeenCalled();
    expect(state.pendingTasks).toEqual([]);
    expect(state.chain.priority).toBeNull();
  });
});

describe("Resolution Step: forged at its start (468.3.d)", () => {
  it("both alive: 3d recalls the attacker; No Result; p2 keeps control; no Combat restaged", () => {
    const { state, events, a, d, bf } = resolveForged([3], [3], (draft, { a, d }) => {
      draft.cards[a[0]!]!.damage = 1;
      draft.cards[d[0]!]!.damage = 1;
    });
    expect(state.players.p1.base).toContain(a[0]);
    expect(events).toContainEqual({ kind: "recalled", card: a[0], seat: "p1" });
    // 468.1.a.1: both healed, the recalled attacker too.
    expect(state.cards[a[0]!]!.damage).toBe(0);
    expect(state.cards[d[0]!]!.damage).toBe(0);
    expect(ofKind(events, "combatEnded")).toEqual([
      { kind: "combatEnded", battlefield: bf, result: "noResult" },
    ]);
    const field = state.battlefields[0]!;
    expect(field.controller).toBe("p2");
    expect(field.contestedBy).toBeNull();
    expect(field.staged).toEqual({ showdown: false, combat: false });
    expect(ofKind(events, "combatStaged")).toEqual([]);
    expect(ofKind(events, "controlEstablished")).toEqual([]);
    neutralOpen(state, "p1");
  });

  it("both alive without the recall: No Result; a Showdown and a Combat are Staged again (468.3.d.1)", () => {
    vi.spyOn(COMBAT_CLEANUP_STEPS, "recallAttackers").mockReturnValue(false);
    const { state, events, a, d, bf } = resolveForged([3], [3], () => {});
    expect(ofKind(events, "combatEnded")).toEqual([
      { kind: "combatEnded", battlefield: bf, result: "noResult" },
    ]);
    // 468.5 does not run: no control change, Contested stays.
    expect(ofKind(events, "controlEstablished")).toEqual([]);
    expect(ofKind(events, "showdownStaged")).toEqual([{ kind: "showdownStaged", battlefield: bf }]);
    expect(ofKind(events, "combatStaged")).toEqual([{ kind: "combatStaged", battlefield: bf }]);
    // Staged before the Combat ends; the next Cleanup opens the new Combat.
    const ended = events.findIndex((event) => event.kind === "combatEnded");
    const staged = events.findIndex((event) => event.kind === "combatStaged");
    const restarted = events.findIndex((event) => event.kind === "combatStarted");
    expect(staged).toBeLessThan(ended);
    expect(restarted).toBeGreaterThan(ended);
    expect(state.battlefields[0]!.controller).toBe("p2");
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
    expect(state.showdown?.combat).toEqual({
      attacker: "p1",
      defender: "p2",
      designations: { [a[0]!]: "attacker", [d[0]!]: "defender" },
      step: "showdown",
    });
  });

  it("a Pending item waits the result Task; a Cleanup before control does not undo the restage", () => {
    vi.spyOn(COMBAT_CLEANUP_STEPS, "recallAttackers").mockReturnValue(false);
    const rules = engineRules({ itemTypes: { testTrigger: { resolve: () => {} } } });
    const { state, events, bf } = resolveForged(
      [3],
      [3],
      (draft) => {
        pushPending(draft, {
          kind: "ability",
          controller: "p1",
          payload: { type: "testTrigger" },
          origin: "triggered",
        });
      },
      rules,
    );
    // The item was finalized (FEPR) before the Combat Result was determined.
    expect(state.chain.items.map((item) => item.status)).not.toContain("pending");
    expect(ofKind(events, "combatEnded")).toEqual([
      { kind: "combatEnded", battlefield: bf, result: "noResult" },
    ]);
    const field = state.battlefields[0]!;
    expect(ofKind(events, "controlEstablished")).toEqual([]);
    expect(field.controller).toBe("p2");
    expect(field.contestedBy).toBe("p1");
    // The chain is open, so the new Combat waits Staged (323.12).
    expect(field.staged).toEqual({ showdown: true, combat: true });
  });

  it("records the recall in the CombatState (468.3.d)", () => {
    const seen: unknown[] = [];
    const end: CombatHook = (draft) => {
      seen.push(draft.showdown?.combat?.recalled);
    };
    resolveForged([3], [3], () => {}, engineRules({ combat: { end } }));
    expect(seen).toEqual([true]);
  });
});

describe("Resolution Step: end of Combat (468.7)", () => {
  it("a thisCombat effect expires at the end of the Combat; a thisTurn one stays", () => {
    const flow = setup([3], [2]);
    const [attacker] = flow.attackers;
    const rules = DEFAULT_RULES;
    const moved = act(
      flow.before,
      {
        type: "standardMove",
        seat: "p1",
        unitIds: flow.attackers,
        destination: { kind: "battlefield", id: flow.bf },
      },
      rules,
    );
    const boosted = produce(moved.state, (draft) => {
      for (const duration of ["thisCombat", "thisTurn"] as const) {
        addEffect(draft, DEFS, {
          sourceId: attacker!,
          target: attacker!,
          op: { kind: "modifyMight", amount: 1 },
          duration,
        });
      }
      draft.pendingTasks = [];
    });
    expect(boosted.effects.map((effect) => effect.duration)).toEqual(["thisCombat", "thisTurn"]);
    const p1 = act(boosted, { type: "passFocus", seat: "p1" }, rules);
    const done = act(p1.state, { type: "passFocus", seat: "p2" }, rules);
    expect(ofKind(done.events, "combatEnded")).toHaveLength(1);
    expect(done.state.effects.map((effect) => effect.duration)).toEqual(["thisTurn"]);
  });

  it("calls the end hook once, after the designations are removed and before thisCombat expires", () => {
    const flow = setup([3], [2], (draft) => {
      addEffect(draft, DEFS, {
        sourceId: draft.players.p1.base[0]!,
        target: draft.players.p1.base[0]!,
        op: { kind: "modifyMight", amount: 1 },
        duration: "thisCombat",
      });
      draft.pendingTasks = [];
    });
    const seen: { designations: object; effects: number }[] = [];
    const end = vi.fn<CombatHook>((draft, battlefield) => {
      expect(battlefield).toBe(flow.bf);
      seen.push({
        designations: { ...draft.showdown!.combat!.designations },
        effects: draft.effects.length,
      });
    });
    const { state } = fight(flow, engineRules({ combat: { end } }));
    expect(end).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([{ designations: {}, effects: 1 }]);
    expect(state.effects).toEqual([]);
    expect(state.showdown).toBeNull();
  });
});
