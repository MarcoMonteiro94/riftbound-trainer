import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  addEffect,
  cardInstanceId,
  engineRules,
  expireThisCombatEffects,
  getMight,
  markCleanup,
  mightForReference,
  resolveMight,
  runTasks,
  type CardDefinitionMap,
  type ContinuousEffect,
  type EffectProvider,
  type GameState,
  type NewContinuousEffect,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

const id = cardInstanceId;
/** p1's unit in base in `makeState`. */
const UNIT = id("c5");
/** p2's unit in base in `makeState`. */
const OTHER = id("c8");
const SOURCE = id("c3");

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  two: { ...BASE_DEFS.unit!, id: "two", might: 2 },
  four: { ...BASE_DEFS.unit!, id: "four", might: 4 },
  five: { ...BASE_DEFS.unit!, id: "five", might: 5 },
};

/** `makeState` with p1's unit as `defId` and `damage` marked on it. */
function stateWith(defId = "unit", damage = 0): GameState {
  return produce(makeState(), (draft) => {
    draft.cards[UNIT]!.defId = defId;
    draft.cards[UNIT]!.damage = damage;
  });
}

const setBase = (value: number, target = UNIT): NewContinuousEffect => ({
  sourceId: SOURCE,
  target,
  op: { kind: "setBaseMight", value },
  duration: "permanent",
});

const modify = (
  amount: number,
  limits: { min?: number; max?: number } = {},
  duration: ContinuousEffect["duration"] = "permanent",
): NewContinuousEffect => ({
  sourceId: SOURCE,
  target: UNIT,
  op: { kind: "modifyMight", amount, ...limits },
  duration,
});

/** Add `effects` in order, each in its own draft (no Cleanup is run). */
function withEffects(state: GameState, ...effects: NewContinuousEffect[]): GameState {
  return effects.reduce(
    (current, effect) => produce(current, (draft) => void addEffect(draft, DEFS, effect)),
    state,
  );
}

function run(state: GameState, fn: (draft: Draft<GameState>) => void = () => {}): GameState {
  return produce(state, (draft) => {
    fn(draft);
    runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
  });
}

describe("resolveMight: the layers of 476–479", () => {
  it("a 3-Might unit with no effects is 3 printed, base and effective", () => {
    expect(resolveMight(stateWith(), DEFS, UNIT)).toEqual({ printed: 3, base: 3, effective: 3 });
  });

  it("setBaseMight(5) then modifyMight(+2): base 5, effective 7, whatever the insertion order", () => {
    const a = withEffects(stateWith(), setBase(5), modify(2));
    const b = withEffects(stateWith(), modify(2), setBase(5));
    expect(resolveMight(a, DEFS, UNIT)).toEqual({ printed: 3, base: 5, effective: 7 });
    expect(resolveMight(b, DEFS, UNIT)).toEqual({ printed: 3, base: 5, effective: 7 });
  });

  it("the later setBaseMight wins in layer 2 (482: timestamp order)", () => {
    const state = withEffects(stateWith(), setBase(5), setBase(1));
    expect(resolveMight(state, DEFS, UNIT).base).toBe(1);
  });

  it("increases apply before reductions, whatever the timestamps (479.4.e)", () => {
    const state = withEffects(stateWith(), modify(-4), modify(1));
    expect(state.effects.map((e) => e.timestamp)).toEqual([0, 1]);
    expect(resolveMight(state, DEFS, UNIT).effective).toBe(3 + 1 - 4);
  });

  it("increases before reductions matters for limits: -1 then +2 max 4 on a 3 is 3", () => {
    const passive: EffectProvider = () => [
      {
        id: "passive:max",
        // Later than the -1 (timestamp 0): only the increases-first rule puts it first.
        timestamp: 5,
        sourceId: SOURCE,
        target: UNIT,
        layer: 4,
        op: { kind: "modifyMight", amount: 2, max: 4 },
        duration: "permanent",
      },
    ];
    const state = withEffects(stateWith(), modify(-1));
    // +2 max 4 first (3 → 4, only +1), then -1: 3.
    expect(resolveMight(state, DEFS, UNIT, [passive]).effective).toBe(3);
  });

  it("only the effects on the unit count", () => {
    const state = withEffects(stateWith(), { ...modify(2), target: OTHER });
    expect(resolveMight(state, DEFS, UNIT).effective).toBe(3);
    expect(resolveMight(state, DEFS, OTHER).effective).toBe(5);
  });

  it("does not mutate the state (frozen state)", () => {
    const state = withEffects(stateWith(), setBase(5), modify(2), modify(-1, { min: 1 }));
    const frozen = Object.freeze(structuredClone(state)) as GameState;
    deepFreeze(frozen);
    const before = JSON.stringify(frozen);
    expect(() => resolveMight(frozen, DEFS, UNIT)).not.toThrow();
    expect(resolveMight(frozen, DEFS, UNIT)).toEqual(resolveMight(state, DEFS, UNIT));
    expect(JSON.stringify(frozen)).toBe(before);
  });
});

describe("negative Might (143.2.c)", () => {
  const minus3 = () => withEffects(stateWith("two"), modify(-3));

  it("a 2-Might unit with -3: getMight is -1, mightForReference is 0", () => {
    const state = minus3();
    expect(getMight(state, DEFS, UNIT)).toBe(-1);
    expect(mightForReference(state, DEFS, UNIT)).toBe(0);
  });

  it("increases and reductions use the real value: +2 on it gives 1 (143.2.c.1)", () => {
    const state = withEffects(minus3(), modify(2));
    expect(getMight(state, DEFS, UNIT)).toBe(1);
  });

  it("1 damage is lethal on it and 0 damage is not (142.4.b)", () => {
    const zero = run(minus3());
    expect(zero.players.p1.base).toContain(UNIT);
    const one = run(
      produce(minus3(), (draft) => {
        draft.cards[UNIT]!.damage = 1;
      }),
    );
    expect(one.players.p1.base).not.toContain(UNIT);
  });
});

describe("lethal damage with effects (142.4.b)", () => {
  it("a 5-Might unit with 3 damage that gets -2 dies in the next Cleanup", () => {
    const state = run(stateWith("five", 3));
    expect(state.players.p1.base).toContain(UNIT);
    const next = run(state, (draft) => void addEffect(draft, DEFS, modify(-2)));
    expect(next.players.p1.base).not.toContain(UNIT);
    expect(next.players.p1.trash).toHaveLength(1);
  });

  it("addEffect marks a Cleanup", () => {
    const next = produce(stateWith(), (draft) => void addEffect(draft, DEFS, modify(-2)));
    expect(next.pendingTasks).toEqual([
      { kind: "cleanup", special: null, reasons: ["effectsChanged"] },
    ]);
  });

  it("the lethal check sees the effects of the providers in the rules", () => {
    const minus5: EffectProvider = () => [
      {
        id: "passive:minus",
        timestamp: 0,
        sourceId: SOURCE,
        target: UNIT,
        layer: 4,
        op: { kind: "modifyMight", amount: -5 },
        duration: "permanent",
      },
    ];
    const rules = engineRules({ effectProviders: [minus5] });
    const state = produce(stateWith("unit", 1), (draft) => {
      markCleanup(draft, "statusChange");
      runTasks(draft, { defs: DEFS, effectProviders: rules.effectProviders, rules });
    });
    expect(state.players.p1.base).not.toContain(UNIT);
  });
});

describe("snapshotted limits (479.4.b)", () => {
  it("+3 max 5 on a 4-Might unit is +1, and stays +1 after another +2", () => {
    const once = withEffects(stateWith("four"), modify(3, { max: 5 }));
    expect(once.effects[0]!.snapshot).toBe(1);
    expect(getMight(once, DEFS, UNIT)).toBe(5);
    const twice = withEffects(once, modify(2));
    expect(getMight(twice, DEFS, UNIT)).toBe(7);
  });

  it("an increase is never negative (479.4.c): +3 max 2 on a 4 is +0", () => {
    const state = withEffects(stateWith("four"), modify(3, { max: 2 }));
    expect(state.effects[0]!.snapshot).toBe(0);
    expect(getMight(state, DEFS, UNIT)).toBe(4);
  });

  it("-3 min 2 on a 4-Might unit is -2, and stays -2 after a later +3", () => {
    const state = withEffects(stateWith("four"), modify(-3, { min: 2 }), modify(3));
    expect(state.effects[0]!.snapshot).toBe(-2);
    expect(getMight(state, DEFS, UNIT)).toBe(5);
  });

  it("an effect with no limit has no snapshot", () => {
    const state = withEffects(stateWith(), modify(2));
    expect(state.effects[0]!.snapshot).toBeUndefined();
  });

  it("a passive (provider) limit is evaluated each time against the current Might", () => {
    const passive: EffectProvider = () => [
      {
        id: "passive:upTo5",
        timestamp: 0,
        sourceId: SOURCE,
        target: UNIT,
        layer: 4,
        op: { kind: "modifyMight", amount: 3, max: 5 },
        duration: "permanent",
      },
    ];
    const four = stateWith("four");
    expect(getMight(four, DEFS, UNIT, [passive])).toBe(5);
    expect(getMight(stateWith("two"), DEFS, UNIT, [passive])).toBe(5);
    expect(getMight(stateWith("five"), DEFS, UNIT, [passive])).toBe(5);
  });
});

describe("addEffect", () => {
  it("gives increasing timestamps and ids, and derives the layer from the op", () => {
    const state = withEffects(stateWith(), setBase(4), modify(1));
    expect(state.nextTimestamp).toBe(2);
    expect(state.effects.map(({ id, timestamp, layer }) => ({ id, timestamp, layer }))).toEqual([
      { id: "effect:0", timestamp: 0, layer: 2 },
      { id: "effect:1", timestamp: 1, layer: 4 },
    ]);
  });

  it("returns the stored effect", () => {
    let added: ContinuousEffect | undefined;
    produce(stateWith(), (draft) => {
      added = addEffect(draft, DEFS, modify(1));
    });
    expect(added).toMatchObject({ id: "effect:0", target: UNIT, layer: 4 });
  });
});

describe("expiration (317.2.c, 468.7.c)", () => {
  function threeDurations(): GameState {
    return withEffects(
      stateWith(),
      modify(1, {}, "thisTurn"),
      modify(1, {}, "permanent"),
      modify(1, {}, "thisCombat"),
    );
  }

  it("a thisTurn effect expires in the Ending Special Cleanup; permanent and thisCombat stay", () => {
    const next = run(threeDurations(), (draft) =>
      markCleanup(draft, "phaseTransition", { special: "ending" }),
    );
    expect(next.effects.map((e) => e.duration)).toEqual(["permanent", "thisCombat"]);
    expect(getMight(next, DEFS, UNIT)).toBe(5);
  });

  it("a normal Cleanup expires nothing", () => {
    const next = run(threeDurations(), (draft) => markCleanup(draft, "statusChange"));
    expect(next.effects).toHaveLength(3);
  });

  it("expireThisCombatEffects removes only thisCombat effects and says whether it changed", () => {
    let changed: boolean[] = [];
    const next = produce(threeDurations(), (draft) => {
      changed = [expireThisCombatEffects(draft), expireThisCombatEffects(draft)];
    });
    expect(changed).toEqual([true, false]);
    expect(next.effects.map((e) => e.duration)).toEqual(["thisTurn", "permanent"]);
  });

  it("expiring a thisCombat effect marks a Cleanup, so damage made lethal kills", () => {
    // 3 printed + 2 this combat, with 4 damage: alive until the +2 expires.
    const state = run(withEffects(stateWith("unit", 4), modify(2, {}, "thisCombat")));
    expect(state.players.p1.base).toContain(UNIT);
    const next = run(state, (draft) => void expireThisCombatEffects(draft));
    expect(next.players.p1.base).not.toContain(UNIT);
  });
});

describe("effects on a unit that left the board (124)", () => {
  it("are removed in the Cleanup and do not follow the new instance", () => {
    const state = withEffects(stateWith("unit", 3), modify(2), { ...modify(1), target: OTHER });
    // 3 damage on a 5: alive.
    const alive = run(state);
    expect(alive.players.p1.base).toContain(UNIT);
    // Kill it through lethal damage: 2 more damage.
    const dead = run(
      produce(alive, (draft) => {
        draft.cards[UNIT]!.damage = 5;
      }),
      (draft) => markCleanup(draft, "statusChange"),
    );
    const trashId = dead.players.p1.trash[0]!;
    expect(trashId).not.toBe(UNIT);
    expect(dead.effects.map((e) => e.target)).toEqual([OTHER]);
    expect(dead.effects.some((e) => e.target === trashId)).toBe(false);
    expect(getMight(dead, DEFS, trashId)).toBe(3);
  });

  it("an effect on a unit moved to the trash by hand goes in the next Cleanup", () => {
    const state = withEffects(stateWith(), modify(2));
    const moved = produce(state, (draft) => {
      draft.players.p1.base = [];
      draft.players.p1.trash.push(UNIT);
      markCleanup(draft, "boardChange");
      runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
    });
    expect(moved.effects).toEqual([]);
  });
});

function deepFreeze(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
}
