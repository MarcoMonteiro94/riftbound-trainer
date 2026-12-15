import { produce } from "immer";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RULES,
  applyIntent,
  assertConservation,
  cardInstanceId,
  CLEANUP_STEPS,
  COMBAT_CLEANUP_STEPS,
  emptyRunePool,
  ENDING_CLEANUP_STEPS,
  getMight,
  InternalEngineError,
  markCleanup,
  MAX_CLEANUP_ITERATIONS,
  runTasks,
  type GameEvent,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const id = cardInstanceId;
/** p1's unit in base in `makeState` (Might 3). */
const P1_UNIT = id("c5");
/** p2's unit in base in `makeState` (Might 3). */
const P2_UNIT = id("c8");

/** A rune in p1's base, so `activateRune exhaust` gives an intent that marks a Cleanup. */
function withRune(state: GameState = makeState()): GameState {
  return produce(state, (draft) => {
    const rune = draft.players.p1.runeDeck.shift()!;
    draft.players.p1.base.push(rune);
  });
}
const EXHAUST: IntentInput = { type: "activateRune", seat: "p1", runeId: "c4", ability: "exhaust" };

/** Run `fn` on a draft of `state`; returns the next state and the events `runTasks` produced. */
function runOn(
  state: GameState,
  fn: (draft: Parameters<typeof runTasks>[0]) => void,
): { state: GameState; events: GameEvent[] } {
  let events: GameEvent[] = [];
  const next = produce(state, (draft) => {
    fn(draft);
    events = runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
  });
  return { state: next, events };
}

const cleanups = (events: GameEvent[]) => events.filter((event) => event.kind === "cleanup");

afterEach(() => vi.restoreAllMocks());

describe("getMight", () => {
  it("reads the printed Might of the card's definition", () => {
    expect(getMight(makeState(), DEFS, P1_UNIT)).toBe(3);
  });

  it("is 0 for a unit printed with 0 Might", () => {
    const state = produce(makeState(), (draft) => {
      draft.cards[P1_UNIT]!.defId = "zeroUnit";
    });
    expect(getMight(state, DEFS, P1_UNIT)).toBe(0);
  });

  it("throws an internal engine error for an unknown card or definition", () => {
    expect(() => getMight(makeState(), DEFS, id("nope"))).toThrow(InternalEngineError);
    const state = produce(makeState(), (draft) => {
      draft.cards[P1_UNIT]!.defId = "missing";
    });
    expect(() => getMight(state, DEFS, P1_UNIT)).toThrow(InternalEngineError);
  });
});

describe("step 3a: units with lethal damage die (323.4, 142.4.b)", () => {
  it("kills a 3-Might unit with 3 damage into its owner's trash as a new object", () => {
    const state = produce(makeState(), (draft) => {
      draft.cards[P2_UNIT]!.damage = 3;
    });
    const { state: next, events } = runOn(state, (draft) => markCleanup(draft, "statusChange"));

    expect(next.cards[P2_UNIT]).toBeUndefined();
    expect(next.players.p2.base).not.toContain(P2_UNIT);
    const trashed = next.players.p2.trash.at(-1)!;
    expect(trashed).not.toBe(P2_UNIT);
    expect(next.cards[trashed]).toMatchObject({ defId: "unit", owner: "p2", damage: 0 });
    expect(events).toContainEqual({
      kind: "unitKilled",
      unit: P2_UNIT,
      owner: "p2",
      trashId: trashed,
      cause: "lethal",
      attributedTo: null,
    });
    expect(() => assertConservation(next)).not.toThrow();
  });

  it("goes to the owner's trash even when another player controls the unit", () => {
    const state = produce(makeState(), (draft) => {
      const unit = draft.cards[P2_UNIT]!;
      unit.controller = "p1";
      unit.damage = 5;
      draft.players.p2.base = [];
      draft.battlefields[0]!.units.push(P2_UNIT);
    });
    const { state: next } = runOn(state, (draft) => markCleanup(draft, "boardChange"));
    expect(next.battlefields[0]!.units).toEqual([]);
    expect(next.players.p2.trash).toHaveLength(1);
    expect(next.players.p1.trash).toHaveLength(0);
    expect(next.cards[next.players.p2.trash[0]!]).toMatchObject({ owner: "p2", controller: "p2" });
  });

  it("does not kill a unit whose damage is below its Might", () => {
    const state = produce(makeState(), (draft) => {
      draft.cards[P2_UNIT]!.damage = 2;
    });
    const { state: next, events } = runOn(state, (draft) => markCleanup(draft, "statusChange"));
    expect(next.cards[P2_UNIT]!.damage).toBe(2);
    expect(events.some((event) => event.kind === "unitKilled")).toBe(false);
  });

  it("does not kill a 0-Might unit with 0 damage (lethal damage is non-zero)", () => {
    const state = produce(makeState(), (draft) => {
      draft.cards[P1_UNIT]!.defId = "zeroUnit";
    });
    const { state: next } = runOn(state, (draft) => markCleanup(draft, "statusChange"));
    expect(next.players.p1.base).toContain(P1_UNIT);
  });

  it("kills a 0-Might unit with 1 damage", () => {
    const state = produce(makeState(), (draft) => {
      draft.cards[P1_UNIT]!.defId = "zeroUnit";
      draft.cards[P1_UNIT]!.damage = 1;
    });
    const { state: next } = runOn(state, (draft) => markCleanup(draft, "statusChange"));
    expect(next.players.p1.base).not.toContain(P1_UNIT);
    expect(next.players.p1.trash).toHaveLength(1);
  });

  it("kills every lethal unit in the same step, in a deterministic order", () => {
    const state = produce(makeState(), (draft) => {
      draft.cards[P1_UNIT]!.damage = 3;
      draft.cards[P2_UNIT]!.damage = 4;
    });
    const { events } = runOn(state, (draft) => markCleanup(draft, "statusChange"));
    const killed = events.flatMap((event) => (event.kind === "unitKilled" ? [event.unit] : []));
    expect(killed).toEqual([P1_UNIT, P2_UNIT]);
    // The kills changed the state, so a second Cleanup ran and found nothing.
    expect(cleanups(events)).toHaveLength(2);
  });

  it("ignores damage on cards that are not units", () => {
    const state = produce(withRune(), (draft) => {
      draft.cards[id("c4")]!.damage = 9;
    });
    const { state: next } = runOn(state, (draft) => markCleanup(draft, "statusChange"));
    expect(next.players.p1.base).toContain(id("c4"));
  });
});

describe("runTasks and markCleanup (318–322, 333–334)", () => {
  it("does nothing without pending tasks", () => {
    const { state: next, events } = runOn(makeState(), () => {});
    expect(events).toEqual([]);
    expect(next.pendingTasks).toEqual([]);
  });

  it("runs a single Cleanup for several reasons marked together, and logs them", () => {
    const { state: next, events } = runOn(makeState(), (draft) => {
      markCleanup(draft, "boardChange");
      markCleanup(draft, "statusChange");
      markCleanup(draft, "boardChange");
    });
    expect(events).toEqual([
      { kind: "cleanup", special: null, reasons: ["boardChange", "statusChange"] },
    ]);
    expect(next.pendingTasks).toEqual([]);
  });

  it("runs the steps in rule order", () => {
    const order: string[] = [];
    for (const name of Object.keys(CLEANUP_STEPS) as (keyof typeof CLEANUP_STEPS)[]) {
      vi.spyOn(CLEANUP_STEPS, name).mockImplementation(() => {
        order.push(name);
        return false;
      });
    }
    runOn(makeState(), (draft) => markCleanup(draft, "phaseTransition"));
    expect(order).toEqual([
      "victory",
      "combatDesignations",
      "killLethalDamage",
      "removeStaleEffects",
      "battlefieldControl",
      "recallAndRemoveHidden",
      "stageShowdowns",
      "stageCombats",
      "removeContested",
      "startShowdown",
      "startCombat",
    ]);
  });

  it("repeats the Cleanup when a step changed the state (322)", () => {
    vi.spyOn(CLEANUP_STEPS, "battlefieldControl").mockImplementationOnce(() => true);
    const { state: next, events } = applyIntent(withRune(), EXHAUST, DEFS);
    expect(cleanups(events)).toEqual([
      { kind: "cleanup", special: null, reasons: ["statusChange"] },
      { kind: "cleanup", special: null, reasons: ["cleanupChanged"] },
    ]);
    expect(next.pendingTasks).toEqual([]);
  });

  it("runs the repeat Cleanup right after the one that changed, before other tasks (322)", () => {
    vi.spyOn(CLEANUP_STEPS, "battlefieldControl").mockImplementationOnce(() => true);
    const { events } = runOn(makeState(), (draft) => {
      markCleanup(draft, "boardChange");
      markCleanup(draft, "phaseTransition", { special: "ending" });
    });
    expect(cleanups(events)).toEqual([
      { kind: "cleanup", special: null, reasons: ["boardChange"] },
      { kind: "cleanup", special: null, reasons: ["cleanupChanged"] },
      { kind: "cleanup", special: "ending", reasons: ["phaseTransition"] },
    ]);
  });

  it("queues a normal Cleanup marked after a Special one behind it", () => {
    const queued = produce(makeState(), (draft) => {
      markCleanup(draft, "boardChange");
      markCleanup(draft, "phaseTransition", { special: "ending" });
      markCleanup(draft, "statusChange");
    }).pendingTasks;
    expect(queued).toEqual([
      { kind: "cleanup", special: null, reasons: ["boardChange"] },
      { kind: "cleanup", special: "ending", reasons: ["phaseTransition"] },
      { kind: "cleanup", special: null, reasons: ["statusChange"] },
    ]);
  });

  it("throws an internal engine error for a card on the board with no definition", () => {
    const state = produce(makeState(), (draft) => {
      draft.cards[P1_UNIT]!.defId = "missing";
    });
    expect(() => runOn(state, (draft) => markCleanup(draft, "boardChange"))).toThrow(
      InternalEngineError,
    );
  });

  it("throws an internal engine error after 100 Cleanups and leaves the input untouched", () => {
    const step = vi.spyOn(CLEANUP_STEPS, "recallAndRemoveHidden").mockImplementation(() => true);
    const state = withRune();
    const snapshot = structuredClone(state);
    expect(() => applyIntent(state, EXHAUST, DEFS)).toThrow(InternalEngineError);
    expect(MAX_CLEANUP_ITERATIONS).toBe(100);
    expect(step).toHaveBeenCalledTimes(MAX_CLEANUP_ITERATIONS);
    expect(state).toEqual(snapshot);
    expect(state.seq).toBe(0);
  });

  it("only queues the Cleanup while a chain item is resolving (321)", () => {
    const state = produce(makeState(), (draft) => {
      draft.cards[P2_UNIT]!.damage = 3;
    });
    const during = runOn(state, (draft) => {
      draft.resolving = true;
      markCleanup(draft, "chainItemRemoved");
    });
    expect(during.events).toEqual([]);
    expect(during.state.pendingTasks).toEqual([
      { kind: "cleanup", special: null, reasons: ["chainItemRemoved"] },
    ]);
    expect(during.state.players.p2.base).toContain(P2_UNIT);

    const after = runOn(during.state, (draft) => {
      draft.resolving = false;
    });
    expect(cleanups(after.events)[0]).toEqual({
      kind: "cleanup",
      special: null,
      reasons: ["chainItemRemoved"],
    });
    expect(after.state.players.p2.base).not.toContain(P2_UNIT);
    expect(after.state.pendingTasks).toEqual([]);
  });

  it("leaves a queued Cleanup for later when applyIntent ends during a resolution", () => {
    const state = produce(withRune(), (draft) => {
      draft.resolving = true;
    });
    const { state: next, events } = applyIntent(state, EXHAUST, DEFS);
    expect(cleanups(events)).toEqual([]);
    expect(next.pendingTasks).toHaveLength(1);
  });
});

describe("Ending Special Cleanup (317.2, 324)", () => {
  function damagedWithPools(): GameState {
    return produce(makeState(), (draft) => {
      draft.cards[P1_UNIT]!.damage = 2;
      draft.cards[P2_UNIT]!.damage = 1;
      draft.runePools.p1.energy = 2;
      draft.runePools.p2.power.calm = 1;
      draft.runePools.p2.universal = 1;
    });
  }

  it("heals every unit and empties both Rune Pools", () => {
    const { state: next } = runOn(damagedWithPools(), (draft) =>
      markCleanup(draft, "phaseTransition", { special: "ending" }),
    );
    expect(next.cards[P1_UNIT]!.damage).toBe(0);
    expect(next.cards[P2_UNIT]!.damage).toBe(0);
    expect(next.runePools).toEqual({ p1: emptyRunePool(), p2: emptyRunePool() });
  });

  it("heals units only, not other cards", () => {
    const state = produce(withRune(damagedWithPools()), (draft) => {
      draft.cards[id("c4")]!.damage = 1;
    });
    const { state: next } = runOn(state, (draft) =>
      markCleanup(draft, "phaseTransition", { special: "ending" }),
    );
    expect(next.cards[id("c4")]!.damage).toBe(1);
  });

  it("kills lethal units at 3a, before the heal at 3c", () => {
    const state = produce(damagedWithPools(), (draft) => {
      draft.cards[P2_UNIT]!.damage = 3;
    });
    const { state: next } = runOn(state, (draft) =>
      markCleanup(draft, "phaseTransition", { special: "ending" }),
    );
    expect(next.players.p2.base).not.toContain(P2_UNIT);
    expect(next.players.p2.trash).toHaveLength(1);
  });

  it("runs 3c, 3d and 3e between 3a and step 4", () => {
    const order: string[] = [];
    const spy = <T extends object>(steps: T, name: keyof T & string) =>
      vi.spyOn(steps, name as never).mockImplementation((() => {
        order.push(name);
        return false;
      }) as never);
    spy(CLEANUP_STEPS, "killLethalDamage");
    spy(CLEANUP_STEPS, "battlefieldControl");
    spy(ENDING_CLEANUP_STEPS, "healUnits");
    spy(ENDING_CLEANUP_STEPS, "expireThisTurnEffects");
    spy(ENDING_CLEANUP_STEPS, "emptyRunePools");
    runOn(makeState(), (draft) => markCleanup(draft, "phaseTransition", { special: "ending" }));
    expect(order).toEqual([
      "killLethalDamage",
      "healUnits",
      "expireThisTurnEffects",
      "emptyRunePools",
      "battlefieldControl",
    ]);
  });

  it("follows with a normal Cleanup, without 3c–3e, when it changed the state (324.2)", () => {
    const heal = vi.spyOn(ENDING_CLEANUP_STEPS, "healUnits");
    const empty = vi.spyOn(ENDING_CLEANUP_STEPS, "emptyRunePools");
    const { events } = runOn(damagedWithPools(), (draft) =>
      markCleanup(draft, "phaseTransition", { special: "ending" }),
    );
    expect(cleanups(events)).toEqual([
      { kind: "cleanup", special: "ending", reasons: ["phaseTransition"] },
      { kind: "cleanup", special: null, reasons: ["cleanupChanged"] },
    ]);
    expect(heal).toHaveBeenCalledTimes(1);
    expect(empty).toHaveBeenCalledTimes(1);
  });

  it("does not need a second Cleanup when nothing changed", () => {
    const { events } = runOn(makeState(), (draft) =>
      markCleanup(draft, "phaseTransition", { special: "ending" }),
    );
    expect(cleanups(events)).toHaveLength(1);
  });

  it("is not merged with a normal Cleanup already queued", () => {
    const { events } = runOn(makeState(), (draft) => {
      markCleanup(draft, "boardChange");
      markCleanup(draft, "phaseTransition", { special: "ending" });
    });
    expect(cleanups(events).map((event) => event.special)).toEqual([null, "ending"]);
  });
});

describe("reducers mark a Cleanup (319)", () => {
  it("exhausting a rune (a status change, 319.7) runs a Cleanup", () => {
    const { events } = applyIntent(withRune(), EXHAUST, DEFS);
    expect(events.at(-1)).toEqual({ kind: "cleanup", special: null, reasons: ["statusChange"] });
  });

  it("recycling a rune (it leaves the board, 319.6) runs a Cleanup", () => {
    const { events } = applyIntent(
      withRune(),
      { type: "activateRune", seat: "p1", runeId: "c4", ability: "recycle" },
      DEFS,
    );
    expect(events.at(-1)).toEqual({ kind: "cleanup", special: null, reasons: ["boardChange"] });
  });

  it("a Cleanup run by applyIntent kills a unit with lethal damage", () => {
    const state = produce(withRune(), (draft) => {
      draft.cards[P2_UNIT]!.damage = 3;
    });
    const { state: next, events } = applyIntent(state, EXHAUST, DEFS);
    expect(next.players.p2.base).not.toContain(P2_UNIT);
    expect(events.map((event) => event.kind)).toEqual([
      "runeActivated",
      "cleanup",
      "leftBoard",
      "unitKilled",
      "cleanup",
    ]);
  });
});

describe("Combat Special Cleanup (468.1.a)", () => {
  it("runs 3c (heal) and 3d (recall Attackers) between 3a and step 4", () => {
    const order: string[] = [];
    const spy = <T extends object>(steps: T, name: keyof T & string) =>
      vi.spyOn(steps, name as never).mockImplementation((() => {
        order.push(name);
        return false;
      }) as never);
    spy(CLEANUP_STEPS, "killLethalDamage");
    spy(CLEANUP_STEPS, "battlefieldControl");
    spy(COMBAT_CLEANUP_STEPS, "healUnits");
    spy(COMBAT_CLEANUP_STEPS, "recallAttackers");
    spy(ENDING_CLEANUP_STEPS, "emptyRunePools");
    const { events } = runOn(makeState(), (draft) =>
      markCleanup(draft, "chainItemRemoved", { special: "combat" }),
    );
    expect(order).toEqual([
      "killLethalDamage",
      "healUnits",
      "recallAttackers",
      "battlefieldControl",
    ]);
    expect(cleanups(events)[0]).toEqual({
      kind: "cleanup",
      special: "combat",
      reasons: ["chainItemRemoved"],
    });
  });
});
