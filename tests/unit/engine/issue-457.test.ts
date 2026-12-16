import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  collectTriggers,
  type CardDefinitionMap,
  type GameEvent,
  type GameState,
} from "@/lib/sim/engine";
import {
  effectOpSchema,
  keywordInstanceSchema,
  stepSchema,
  triggerConditionSchema,
} from "@/lib/sim/scripts";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

const dynamicAssault = {
  kind: "grantKeyword" as const,
  target: "self" as const,
  keyword: "assault" as const,
  value: {
    countOf: { type: "unit" as const, controller: "enemy" as const, location: "here" as const },
  },
};

describe("lot #457: DSL schemas for the new gaps", () => {
  it("accepts a dynamic value in a summing grantKeyword (step and op)", () => {
    expect(stepSchema.parse(dynamicAssault)).toEqual(dynamicAssault);
    expect(
      effectOpSchema.parse({
        kind: "grantKeyword",
        keyword: {
          id: "assault",
          value: { mightOf: "self" },
        },
      }),
    ).toMatchObject({ kind: "grantKeyword", keyword: { id: "assault" } });
    expect(
      keywordInstanceSchema.safeParse({ id: "deflect", value: { countOf: { type: "unit" } } })
        .success,
    ).toBe(true);
  });

  it("rejects dynamic values outside summing keywords and costs in summing keywords", () => {
    expect(keywordInstanceSchema.safeParse({ id: "assault", value: { energy: 1 } }).success).toBe(
      false,
    );
    expect(
      keywordInstanceSchema.safeParse({ id: "ganking", value: { countOf: { type: "unit" } } })
        .success,
    ).toBe(false);
    expect(stepSchema.safeParse({ ...dynamicAssault, value: { energy: 1 } }).success).toBe(false);
    expect(
      stepSchema.safeParse({
        kind: "grantKeyword",
        target: "self",
        keyword: "ganking",
        value: { countOf: { type: "unit" } },
      }).success,
    ).toBe(false);
  });

  it("accepts grantKeywordsFrom and raiseMightTo steps", () => {
    const from = {
      kind: "grantKeywordsFrom",
      target: { bound: "unit" },
      from: "self",
      duration: "thisTurn",
    };
    const raise = {
      kind: "raiseMightTo",
      target: { bound: "target" },
      to: { bound: "other" },
      duration: "thisTurn",
    };
    expect(stepSchema.parse(from)).toEqual(from);
    expect(stepSchema.parse(raise)).toEqual(raise);
    expect(stepSchema.safeParse({ ...from, extra: 1 }).success).toBe(false);
    expect(stepSchema.safeParse({ ...raise, extra: 1 }).success).toBe(false);
  });

  it("accepts beforeBattlefieldStatus on triggers and rejects Contested", () => {
    for (const status of ["occupied", "uncontrolled", "open"] as const) {
      expect(
        triggerConditionSchema.parse({
          event: "scored",
          method: "conquer",
          beforeBattlefieldStatus: status,
        }),
      ).toMatchObject({ beforeBattlefieldStatus: status });
    }
    expect(
      triggerConditionSchema.safeParse({
        event: "scored",
        beforeBattlefieldStatus: "contested",
      }).success,
    ).toBe(false);
  });
});

describe("lot #457: pre-event battlefield status for triggers", () => {
  const triggered = {
    id: "onConquerBeforeStatus",
    kind: "triggered" as const,
    trigger: {
      event: "scored" as const,
      method: "conquer" as const,
      filter: { self: true },
      beforeBattlefieldStatus: "open" as const,
    },
    effect: { kind: "gainPoint" as const, amount: 1 },
  };
  const DEFS: CardDefinitionMap = {
    ...BASE_DEFS,
    unit: { ...BASE_DEFS.unit!, abilities: [triggered] },
  };

  function states() {
    const before = makeState();
    const unit = before.players.p1.base[0]!;
    const battlefield = before.battlefields[0]!;
    const after = produce(before, (draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== unit);
      draft.battlefields[0]!.units.push(unit);
      draft.battlefields[0]!.controller = "p1";
    });
    const event: GameEvent = {
      kind: "scored",
      seat: "p1",
      battlefield: battlefield.card,
      method: "conquer",
    };
    return { before, after, event, unit, battlefield };
  }

  it("reads the battlefield status in the state before the event, not after", () => {
    const { before, after, event, battlefield } = states();
    // The battlefield is open before the unit moves and controlled/occupied after.
    expect(collectTriggers(after, [event], DEFS, { before })).toEqual([
      expect.objectContaining({
        abilityId: "onConquerBeforeStatus",
        eventBattlefield: battlefield.card,
      }),
    ]);
    // Without the before state (already occupied and controlled) it does not match.
    expect(collectTriggers(after, [event], DEFS)).toEqual([]);
  });

  it("does not match when the battlefield was controlled before the Conquer", () => {
    const { before, after, event } = states();
    const controlledBefore: GameState = produce(before, (draft) => {
      draft.battlefields[0]!.controller = "p2";
    });
    expect(collectTriggers(after, [event], DEFS, { before: controlledBefore })).toEqual([]);
  });

  it("distinguishes open from uncontrolled in the pre-event state", () => {
    const uncontrolled = {
      ...triggered,
      trigger: { ...triggered.trigger, beforeBattlefieldStatus: "uncontrolled" as const },
    };
    const DEFS_UNCONTROLLED: CardDefinitionMap = {
      ...BASE_DEFS,
      unit: { ...BASE_DEFS.unit!, abilities: [uncontrolled] },
    };
    const { before, after, event, unit } = states();
    const occupiedBefore = produce(before, (draft) => {
      draft.battlefields[0]!.units.push(unit);
    });
    expect(collectTriggers(after, [event], DEFS_UNCONTROLLED)).toEqual([]);
    expect(collectTriggers(after, [event], DEFS_UNCONTROLLED, { before })).toEqual([
      expect.objectContaining({ abilityId: "onConquerBeforeStatus" }),
    ]);
    expect(collectTriggers(after, [event], DEFS_UNCONTROLLED, { before: occupiedBefore })).toEqual([
      expect.objectContaining({ abilityId: "onConquerBeforeStatus" }),
    ]);
    const controlledBefore: GameState = produce(before, (draft) => {
      draft.battlefields[0]!.controller = "p2";
      draft.battlefields[0]!.units.push(unit);
    });
    expect(
      collectTriggers(after, [event], DEFS_UNCONTROLLED, { before: controlledBefore }),
    ).toEqual([]);
  });
});
