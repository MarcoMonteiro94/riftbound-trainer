import { produce, type Draft } from "immer";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertConservation,
  cardInstanceId,
  dealDamage,
  engineRules,
  healUnits,
  InternalEngineError,
  killUnits,
  markCleanup,
  projectState,
  runTasks,
  type DeathHook,
  type EngineRules,
  type GameEvent,
  type GameState,
  type ReplacementKind,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const id = cardInstanceId;
/** p1's unit in base in `makeState` (Might 3). */
const P1_UNIT = id("c5");
/** p2's unit in base in `makeState` (Might 3). */
const P2_UNIT = id("c8");
/** A card standing in for the spell that deals the damage. */
const SPELL = id("c3");
const OTHER_SPELL = id("c7");

/** The replacement kinds a test adds (`fakeReplacement`); cleared after each test. */
let extraKinds: Record<string, ReplacementKind> = {};
afterEach(() => {
  extraKinds = {};
});

/** The rules of the current test: the default ones plus its fake replacement kinds. */
const rules = (): EngineRules => engineRules({ replacementKinds: extraKinds });

function fakeReplacement(name: string, kind: ReplacementKind): (s: GameState) => GameState {
  extraKinds = { ...extraKinds, [name]: kind };
  return (state) => ({
    ...state,
    replacements: [
      ...state.replacements,
      { id: name, kind: name, timestamp: 1, sourceId: null, controller: "p1" },
    ],
  });
}

/** Run `fn` on a draft of `state`, then the queued Tasks; returns the state and all events. */
function run(
  state: GameState,
  fn: (draft: Draft<GameState>, events: GameEvent[]) => void,
): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const next = produce(state, (draft) => {
    fn(draft, events);
    events.push(...runTasks(draft, { defs: DEFS, rules: rules() }));
  });
  return { state: next, events };
}

const ofKind = <K extends GameEvent["kind"]>(events: GameEvent[], kind: K) =>
  events.filter((event): event is Extract<GameEvent, { kind: K }> => event.kind === kind);

/** p2's unit moved to the battlefield (still controlled by p2). */
function p2UnitAtBattlefield(state: GameState = makeState()): GameState {
  return produce(state, (draft) => {
    draft.players.p2.base = [];
    draft.battlefields[0]!.units.push(P2_UNIT);
  });
}

describe("dealDamage (142.3, 418)", () => {
  it("marks 2 on a Might 3 unit with responsibility and an event; no death", () => {
    const { state, events } = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 2 }],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
      markCleanup(draft, "chainItemRemoved");
    });
    expect(state.cards[P2_UNIT]).toMatchObject({
      damage: 2,
      damageBy: { p1: 2 },
      lastDamage: { source: SPELL, responsible: "p1", combat: false },
    });
    expect(ofKind(events, "damageDealt")).toEqual([
      {
        kind: "damageDealt",
        target: P2_UNIT,
        amount: 2,
        source: SPELL,
        responsible: "p1",
        combat: false,
      },
    ]);
    expect(ofKind(events, "unitKilled")).toEqual([]);
    expect(state.players.p2.base).toContain(P2_UNIT);
  });

  it("one more damage kills it in the Cleanup, attributed to the last damage's source (429.5.c)", () => {
    const first = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 2 }],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
    }).state;
    const { state, events } = run(first, (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 1 }],
        { source: OTHER_SPELL, responsible: "p2", rules: rules() },
        events,
      );
      markCleanup(draft, "chainItemRemoved");
    });
    const killed = ofKind(events, "unitKilled");
    expect(killed).toHaveLength(1);
    expect(killed[0]).toMatchObject({
      unit: P2_UNIT,
      owner: "p2",
      cause: "lethal",
      attributedTo: OTHER_SPELL,
    });
    expect(state.cards[P2_UNIT]).toBeUndefined();
    expect(state.players.p2.trash).toEqual([killed[0]!.trashId]);
    expect(() => assertConservation(state)).not.toThrow();
  });

  it("adds up damage by each responsible player (142.3.b)", () => {
    const { state } = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 1 }],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 1 }],
        { source: null, responsible: "p2", rules: rules() },
        events,
      );
    });
    expect(state.cards[P2_UNIT]).toMatchObject({ damage: 2, damageBy: { p1: 1, p2: 1 } });
  });

  it("records combat damage as combat (418.6.c)", () => {
    const { state, events } = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 1 }],
        { source: P1_UNIT, responsible: "p1", combat: true, rules: rules() },
        events,
      );
    });
    expect(state.cards[P2_UNIT]!.lastDamage).toEqual({
      source: P1_UNIT,
      responsible: "p1",
      combat: true,
    });
    expect(ofKind(events, "damageDealt")[0]).toMatchObject({ combat: true });
  });

  it.each([0, -1])("damage %i marks nothing and emits nothing (418.1.e)", (amount) => {
    const before = makeState();
    const { state, events } = run(before, (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount }],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
    });
    expect(state).toEqual(before);
    expect(events).toEqual([]);
  });

  it("rejects a non-integer amount or a target that is not a unit on the board", () => {
    const opts = { source: SPELL, responsible: "p1", rules: rules() } as const;
    expect(() =>
      run(makeState(), (draft) => dealDamage(draft, [{ unit: P2_UNIT, amount: 1.5 }], opts)),
    ).toThrow(InternalEngineError);
    expect(() =>
      run(makeState(), (draft) => dealDamage(draft, [{ unit: id("c7"), amount: 1 }], opts)),
    ).toThrow(InternalEngineError);
  });

  it("marks hits on two units together and both die in the same Cleanup (418.1.c)", () => {
    const damaged = produce(makeState(), (draft) => {
      draft.cards[P1_UNIT]!.damage = 1;
    });
    const { state, events } = run(damaged, (draft, events) => {
      dealDamage(
        draft,
        [
          { unit: P1_UNIT, amount: 2 },
          { unit: P2_UNIT, amount: 3 },
        ],
        { source: SPELL, responsible: "p2", rules: rules() },
        events,
      );
      markCleanup(draft, "chainItemRemoved");
    });
    expect(ofKind(events, "damageDealt").map((event) => event.target)).toEqual([P1_UNIT, P2_UNIT]);
    const firstCleanup = events.findIndex((event) => event.kind === "cleanup");
    expect(events.slice(0, firstCleanup).every((event) => event.kind === "damageDealt")).toBe(true);
    const secondCleanup = events.findIndex((e, i) => i > firstCleanup && e.kind === "cleanup");
    const killedInFirst = events
      .slice(firstCleanup, secondCleanup)
      .filter((event) => event.kind === "unitKilled");
    expect(killedInFirst).toHaveLength(2);
    expect(state.players.p1.base).not.toContain(P1_UNIT);
    expect(state.players.p2.base).not.toContain(P2_UNIT);
  });

  it("merges two hits on the same unit into one instance (418.8)", () => {
    const { state, events } = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [
          { unit: P2_UNIT, amount: 1 },
          { unit: P2_UNIT, amount: 1 },
        ],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
    });
    expect(state.cards[P2_UNIT]!.damage).toBe(2);
    expect(ofKind(events, "damageDealt")).toHaveLength(1);
  });

  it("an interceptor that prevents all damage leaves nothing marked and no event (438.4)", () => {
    const withPrevent = fakeReplacement("test:preventAll", {
      applies: (event) => event.kind === "dealDamage",
      replace: (event) => (event.kind === "dealDamage" ? [{ ...event, amount: 0 }] : [event]),
    });
    const before = withPrevent(makeState());
    const { state, events } = run(before, (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 5 }],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
      markCleanup(draft, "chainItemRemoved");
    });
    expect(state.cards[P2_UNIT]).toMatchObject({ damage: 0, damageBy: {}, lastDamage: null });
    expect(ofKind(events, "damageDealt")).toEqual([]);
    expect(state.players.p2.base).toContain(P2_UNIT);
  });

  it("an interceptor that reduces damage marks only what is left", () => {
    const withReduce = fakeReplacement("test:reduceOne", {
      applies: (event) => event.kind === "dealDamage",
      replace: (event) =>
        event.kind === "dealDamage" ? [{ ...event, amount: event.amount - 1 }] : [event],
    });
    const { state, events } = run(withReduce(makeState()), (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 2 }],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
    });
    expect(state.cards[P2_UNIT]).toMatchObject({ damage: 1, damageBy: { p1: 1 } });
    expect(ofKind(events, "damageDealt")[0]).toMatchObject({ amount: 1 });
  });
});

describe("killUnits (429)", () => {
  it("an instruction kill calls the death hook before moving, then trashes as a new object", () => {
    const seen: { onBoard: boolean; cause: string; attributedTo: unknown }[] = [];
    const hook: DeathHook = (draft, death) => {
      seen.push({
        onBoard: draft.players.p2.base.includes(death.unit),
        cause: death.cause,
        attributedTo: death.attributedTo,
      });
    };
    const { state, events } = run(makeState(), (draft, events) => {
      killUnits(
        draft,
        [P2_UNIT],
        { cause: "instruction", attributedTo: SPELL, onDeath: [hook], rules: rules() },
        events,
      );
    });
    expect(seen).toEqual([{ onBoard: true, cause: "instruction", attributedTo: SPELL }]);
    expect(state.cards[P2_UNIT]).toBeUndefined();
    const trashId = state.players.p2.trash[0]!;
    expect(trashId).not.toBe(P2_UNIT);
    expect(state.cards[trashId]).toMatchObject({ owner: "p2", damage: 0, lastDamage: null });
    expect(ofKind(events, "unitKilled")).toEqual([
      {
        kind: "unitKilled",
        unit: P2_UNIT,
        owner: "p2",
        trashId,
        cause: "instruction",
        attributedTo: SPELL,
      },
    ]);
    expect(() => assertConservation(state)).not.toThrow();
  });

  it("a 'would die, recall instead' interceptor leaves the unit alive in its Base", () => {
    const withRecall = fakeReplacement("test:recallInstead", {
      applies: (event) => event.kind === "kill",
      replace: (event) =>
        event.kind === "kill" ? [{ kind: "recall", card: event.unit }] : [event],
    });
    const hooked: unknown[] = [];
    const hook: DeathHook = (_draft, death) => void hooked.push(death.unit);
    const { state, events } = run(withRecall(p2UnitAtBattlefield()), (draft, events) => {
      killUnits(
        draft,
        [P2_UNIT],
        { cause: "instruction", attributedTo: SPELL, onDeath: [hook], rules: rules() },
        events,
      );
    });
    expect(state.players.p2.base).toEqual([P2_UNIT]);
    expect(state.battlefields[0]!.units).toEqual([]);
    expect(state.players.p2.trash).toEqual([]);
    expect(ofKind(events, "unitKilled")).toEqual([]);
    expect(ofKind(events, "recalled")).toEqual([{ kind: "recalled", card: P2_UNIT, seat: "p2" }]);
    expect(hooked).toEqual([]);
  });

  it("a unit owned by p2 and controlled by p1 goes to its owner's trash", () => {
    const stolen = produce(p2UnitAtBattlefield(), (draft) => {
      draft.cards[P2_UNIT]!.controller = "p1";
    });
    const { state } = run(stolen, (draft, events) => {
      killUnits(
        draft,
        [P2_UNIT],
        { cause: "instruction", attributedTo: SPELL, rules: rules() },
        events,
      );
    });
    expect(state.battlefields[0]!.units).toEqual([]);
    expect(state.players.p1.trash).toEqual([]);
    expect(state.players.p2.trash).toHaveLength(1);
    expect(state.cards[state.players.p2.trash[0]!]).toMatchObject({
      owner: "p2",
      controller: "p2",
    });
  });

  it("a lethal kill in the Cleanup with a controller other than the owner also goes to the owner", () => {
    const stolen = produce(p2UnitAtBattlefield(), (draft) => {
      draft.cards[P2_UNIT]!.controller = "p1";
    });
    const { state, events } = run(stolen, (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 3 }],
        { source: SPELL, responsible: "p2", rules: rules() },
        events,
      );
      markCleanup(draft, "chainItemRemoved");
    });
    expect(state.players.p2.trash).toHaveLength(1);
    expect(state.players.p1.trash).toEqual([]);
    expect(ofKind(events, "unitKilled")[0]).toMatchObject({ cause: "lethal", attributedTo: SPELL });
  });

  it("a lethal kill without a recorded damage is attributed to nothing", () => {
    const state = produce(makeState(), (draft) => {
      draft.cards[P2_UNIT]!.damage = 3;
    });
    const { events } = run(state, (draft) => markCleanup(draft, "statusChange"));
    expect(ofKind(events, "unitKilled")[0]).toMatchObject({ cause: "lethal", attributedTo: null });
  });

  it("rejects a card that is not a unit on the board", () => {
    expect(() =>
      run(makeState(), (draft) =>
        killUnits(draft, [id("c7")], { cause: "instruction", attributedTo: null, rules: rules() }),
      ),
    ).toThrow(InternalEngineError);
  });
});

describe("healUnits (419)", () => {
  it("clears damage, damageBy and lastDamage and emits one event", () => {
    const damaged = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [
          { unit: P1_UNIT, amount: 1 },
          { unit: P2_UNIT, amount: 2 },
        ],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
    }).state;
    const { state, events } = run(damaged, (draft, events) => {
      healUnits(draft, [P1_UNIT, P2_UNIT], events);
    });
    for (const unit of [P1_UNIT, P2_UNIT]) {
      expect(state.cards[unit]).toMatchObject({ damage: 0, damageBy: {}, lastDamage: null });
    }
    expect(events).toEqual([{ kind: "unitsHealed", units: [P1_UNIT, P2_UNIT] }]);
  });

  it("does nothing and emits nothing for units with no damage", () => {
    const before = makeState();
    const { state, events } = run(before, (draft, events) => healUnits(draft, [P1_UNIT], events));
    expect(state).toEqual(before);
    expect(events).toEqual([]);
  });

  it("the Ending Cleanup heals every unit through it", () => {
    const damaged = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 2 }],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
    }).state;
    const { state } = run(damaged, (draft) =>
      markCleanup(draft, "phaseTransition", { special: "ending" }),
    );
    expect(state.cards[P2_UNIT]).toMatchObject({ damage: 0, damageBy: {}, lastDamage: null });
  });
});

describe("projection", () => {
  it("shows damage marks as public, with placeholders carrying none", () => {
    const damaged = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 2 }],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
    }).state;
    const view = projectState(damaged, "p2");
    expect(view.cards[P2_UNIT]).toMatchObject({ damage: 2, damageBy: { p1: 2 } });
    // SPELL is in p1's hand, hidden from p2: the source is relabelled.
    expect(view.cards[P2_UNIT]!.lastDamage?.source).not.toBe(SPELL);
    const handle = view.players.p1.hand[0]!;
    expect(view.cards[handle]).toMatchObject({ damageBy: {}, lastDamage: null });
  });
});

describe("review regressions", () => {
  it("a negative hit does not cancel a valid one on the same unit (418.1.e)", () => {
    const { state } = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [
          { unit: P2_UNIT, amount: 2 },
          { unit: P2_UNIT, amount: -2 },
        ],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
    });
    expect(state.cards[P2_UNIT]!.damage).toBe(2);
  });

  it("a lethal unit whose kill is replaced by a no-op recall lets the Cleanup settle", () => {
    const withRecall = fakeReplacement("test:recallInstead", {
      applies: (event) => event.kind === "kill",
      replace: (event) =>
        event.kind === "kill" ? [{ kind: "recall", card: event.unit }] : [event],
    });
    const { state, events } = run(withRecall(makeState()), (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 3 }],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
      markCleanup(draft, "chainItemRemoved");
    });
    expect(state.players.p2.base).toContain(P2_UNIT);
    expect(ofKind(events, "cleanup")).toHaveLength(1);
  });

  it("a lethal unit already killed by an earlier replaced kill is skipped", () => {
    const redirect = fakeReplacement("test:redirectKill", {
      applies: (event) => event.kind === "kill" && event.unit === P1_UNIT,
      replace: (event) => (event.kind === "kill" ? [{ ...event, unit: P2_UNIT }] : [event]),
    });
    const { state, events } = run(redirect(makeState()), (draft, events) => {
      dealDamage(
        draft,
        [
          { unit: P1_UNIT, amount: 3 },
          { unit: P2_UNIT, amount: 3 },
        ],
        { source: SPELL, responsible: "p1", rules: rules() },
        events,
      );
      markCleanup(draft, "chainItemRemoved");
    });
    expect(ofKind(events, "unitKilled").map((event) => event.unit)).toEqual([P2_UNIT]);
    expect(state.players.p2.trash).toHaveLength(1);
  });

  it("a retired last-damage source shows as retired in the projection", () => {
    const damaged = run(makeState(), (draft, events) => {
      dealDamage(
        draft,
        [{ unit: P2_UNIT, amount: 1 }],
        { source: id("c99"), responsible: "p1", rules: rules() },
        events,
      );
    }).state;
    expect(projectState(damaged, "p1").cards[P2_UNIT]!.lastDamage?.source).toBe("?");
  });
});
