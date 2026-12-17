import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  assertConservation,
  cardInstanceId,
  combatAt,
  ConservationError,
  createGame,
  isShowdownState,
  markCleanup,
  projectState,
  runTasks,
  SEATS,
  turnState,
  type CardDefinition,
  type CardDefinitionMap,
  type GameEvent,
  type GameState,
  type Seat,
  type ShowdownState,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const id = cardInstanceId;
const BF = id("c9");
const P1_UNIT = id("c5");
const P2_UNIT = id("c8");

function setupDefs(): CardDefinitionMap {
  const def = (defId: string, type: CardDefinition["type"]): CardDefinition => ({
    id: defId,
    name: defId,
    type,
    domains: [],
    energyCost: 0,
    powerCost: [],
    tags: [],
  });
  const defs: Record<string, CardDefinition> = {};
  for (const seat of SEATS) {
    defs[`${seat}-legend`] = def(`${seat}-legend`, "legend");
    defs[`${seat}-champion`] = def(`${seat}-champion`, "unit");
    for (let i = 0; i < 8; i++) defs[`${seat}-m${i}`] = def(`${seat}-m${i}`, "unit");
    for (let i = 0; i < 12; i++) defs[`${seat}-r${i}`] = def(`${seat}-r${i}`, "rune");
    for (let i = 0; i < 3; i++) defs[`${seat}-bf${i}`] = def(`${seat}-bf${i}`, "battlefield");
  }
  return defs;
}

function newGame(seed: number): GameState {
  const deck = (seat: Seat) => ({
    legend: `${seat}-legend`,
    champion: `${seat}-champion`,
    mainDeck: Array.from({ length: 8 }, (_, i) => `${seat}-m${i}`),
    runeDeck: Array.from({ length: 12 }, (_, i) => `${seat}-r${i}`),
    battlefields: [0, 1, 2].map((i) => `${seat}-bf${i}`),
  });
  return createGame(
    { seed, mode: "duel", players: { p1: deck("p1"), p2: deck("p2") } },
    setupDefs(),
  );
}

/** Both base units moved to the battlefield, with a Combat Showdown there. */
function combatState(overrides: Partial<ShowdownState> = {}): GameState {
  const base = makeState();
  return {
    ...base,
    players: {
      p1: { ...base.players.p1, base: [] },
      p2: { ...base.players.p2, base: [] },
    },
    battlefields: [
      {
        ...base.battlefields[0]!,
        controller: "p2",
        contestedBy: "p1",
        units: [P1_UNIT, P2_UNIT],
        staged: { showdown: false, combat: false },
      },
    ],
    showdown: {
      battlefield: BF,
      kind: "combat",
      focus: "p1",
      focusPasses: [],
      combat: {
        attacker: "p1",
        defender: "p2",
        designations: { [P1_UNIT]: "attacker", [P2_UNIT]: "defender" },
        step: "showdown",
      },
      ...overrides,
    },
  };
}

describe("createGame initializes the Phase 2 state (343, 472)", () => {
  it("has no Showdown, nothing staged and nothing scored", () => {
    for (const seed of [1, 2, 3]) {
      const state = newGame(seed);
      expect(state.showdown).toBeNull();
      expect(state.battlefields.length).toBeGreaterThan(0);
      for (const bf of state.battlefields) {
        expect(bf.staged).toEqual({ showdown: false, combat: false });
      }
      expect(state.scoredThisTurn).toEqual({ p1: [], p2: [] });
    }
  });
});

describe("assertConservation with a Showdown (462, 466.2.c)", () => {
  it("accepts a Combat Showdown with designations of units at its battlefield", () => {
    expect(() => assertConservation(combatState())).not.toThrow();
  });

  it("accepts a non-combat Showdown", () => {
    const state = combatState({ kind: "nonCombat", combat: null });
    expect(() => assertConservation(state)).not.toThrow();
  });

  it("throws when a designation names a unit not at the Combat's battlefield", () => {
    const state = combatState();
    const broken: GameState = {
      ...state,
      players: { ...state.players, p2: { ...state.players.p2, base: [P2_UNIT] } },
      battlefields: [{ ...state.battlefields[0]!, units: [P1_UNIT] }],
    };
    expect(() => assertConservation(broken)).toThrow(ConservationError);
  });

  it("throws when a designation names an unknown card", () => {
    const state = combatState();
    const broken: GameState = {
      ...state,
      showdown: {
        ...state.showdown!,
        combat: {
          ...state.showdown!.combat!,
          designations: { ...state.showdown!.combat!.designations, [id("c99")]: "attacker" },
        },
      },
    };
    expect(() => assertConservation(broken)).toThrow(ConservationError);
  });

  it("throws when the Showdown is at no battlefield", () => {
    const broken = combatState({ battlefield: id("c3") });
    expect(() => assertConservation(broken)).toThrow(ConservationError);
  });

  it("throws when kind and combat disagree", () => {
    expect(() => assertConservation(combatState({ kind: "nonCombat" }))).toThrow(ConservationError);
    expect(() => assertConservation(combatState({ combat: null }))).toThrow(ConservationError);
  });

  it("throws when attacker and defender are the same player", () => {
    const state = combatState();
    const broken: GameState = {
      ...state,
      showdown: {
        ...state.showdown!,
        combat: { ...state.showdown!.combat!, defender: "p1" },
      },
    };
    expect(() => assertConservation(broken)).toThrow(ConservationError);
  });

  it("throws when scoredThisTurn names a card that is not a battlefield, or repeats one (472)", () => {
    const state = combatState();
    expect(() =>
      assertConservation({ ...state, scoredThisTurn: { p1: [P1_UNIT], p2: [] } }),
    ).toThrow(ConservationError);
    expect(() =>
      assertConservation({ ...state, scoredThisTurn: { p1: [BF, BF], p2: [] } }),
    ).toThrow(ConservationError);
    expect(() =>
      assertConservation({ ...state, scoredThisTurn: { p1: [BF], p2: [BF] } }),
    ).not.toThrow();
  });
});

describe("projection of a Showdown (public state)", () => {
  it("shows focus, kind and designations to both seats", () => {
    const state = {
      ...combatState(),
      scoredThisTurn: { p1: [BF], p2: [] },
    };
    for (const seat of SEATS) {
      const view = projectState(state, seat);
      expect(view.showdown).toEqual(state.showdown);
      expect(view.showdown?.focus).toBe("p1");
      expect(view.showdown?.kind).toBe("combat");
      expect(view.showdown?.combat?.designations).toEqual({
        [P1_UNIT]: "attacker",
        [P2_UNIT]: "defender",
      });
      expect(view.battlefields[0]!.staged).toEqual({ showdown: false, combat: false });
      expect(view.scoredThisTurn).toEqual({ p1: [BF], p2: [] });
      expect(() => assertConservation(view)).not.toThrow();
    }
  });
});

describe("Showdown selectors (343.1)", () => {
  it("isShowdownState is false in Neutral and true with a Showdown", () => {
    expect(isShowdownState(makeState())).toBe(false);
    expect(isShowdownState(combatState())).toBe(true);
    expect(isShowdownState(combatState({ kind: "nonCombat", combat: null }))).toBe(true);
  });

  it("turnState reads the Showdown (308)", () => {
    expect(turnState(makeState()).showdown).toBe(false);
    expect(turnState(combatState()).showdown).toBe(true);
  });

  it("combatAt returns the Combat at that battlefield only", () => {
    const state = combatState();
    expect(combatAt(state, BF)).toEqual(state.showdown!.combat);
    expect(combatAt(makeState(), BF)).toBeNull();
    expect(combatAt(combatState({ kind: "nonCombat", combat: null }), BF)).toBeNull();
    expect(combatAt(state, id("c3"))).toBeNull();
  });
});

describe("Cleanup with an ongoing Showdown (323.5, 323.10, 190.4.b)", () => {
  it("keeps control and Contested at the Showdown's battlefield even without units there", () => {
    const state = combatState({ kind: "nonCombat", combat: null });
    const empty: GameState = {
      ...state,
      players: {
        p1: { ...state.players.p1, base: [P1_UNIT] },
        p2: { ...state.players.p2, base: [P2_UNIT] },
      },
      battlefields: [{ ...state.battlefields[0]!, units: [] }],
    };
    const next = produce(empty, (draft) => {
      markCleanup(draft, "boardChange");
      runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
    });
    expect(next.battlefields[0]!.controller).toBe("p2");
    expect(next.battlefields[0]!.contestedBy).toBe("p1");

    const neutral = produce({ ...empty, showdown: null }, (draft) => {
      markCleanup(draft, "boardChange");
      runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
    });
    expect(neutral.battlefields[0]!.controller).toBeNull();
    expect(neutral.battlefields[0]!.contestedBy).toBeNull();
  });
});

describe("Phase 2 events are part of GameEvent", () => {
  it("accepts every new event kind", () => {
    const events: GameEvent[] = [
      { kind: "pointsGained", seat: "p1", amount: 1 },
      { kind: "pointsLost", seat: "p2", amount: 1 },
      { kind: "scored", seat: "p1", battlefield: BF, method: "conquer" },
      { kind: "finalPointDenied", seat: "p1", battlefield: BF },
      { kind: "controlEstablished", battlefield: BF, seat: "p1" },
      { kind: "showdownStaged", battlefield: BF },
      { kind: "showdownStarted", battlefield: BF, focus: "p1" },
      { kind: "focusPassed", battlefield: BF, from: "p1", to: "p2" },
      { kind: "showdownEnded", battlefield: BF, passedBy: "p2" },
      { kind: "combatStaged", battlefield: BF },
      { kind: "combatStarted", battlefield: BF, attacker: "p1", defender: "p2" },
      {
        kind: "combatDamageAssigned",
        battlefield: BF,
        seat: "p1",
        assignments: [{ unit: P2_UNIT, amount: 3, excess: 0 }],
        excessDamage: 0,
      },
      {
        kind: "damageDealt",
        target: P2_UNIT,
        amount: 3,
        source: P1_UNIT,
        responsible: "p1",
        combat: true,
      },
      { kind: "unitsHealed", units: [P1_UNIT] },
      { kind: "combatEnded", battlefield: BF, result: { winner: "p1", loser: "p2" } },
      {
        kind: "unitMoved",
        unit: P1_UNIT,
        from: { kind: "base", seat: "p1" },
        to: { kind: "battlefield", id: BF },
        by: "p1",
      },
      { kind: "controllerChanged", card: P1_UNIT, from: "p1", to: "p2" },
      { kind: "gameEnded", winner: "p1", reason: "victory" },
    ];
    expect(new Set(events.map((event) => event.kind)).size).toBe(events.length);
  });
});
