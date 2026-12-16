import { describe, expect, it } from "vitest";
import type { Condition, ObjectFilter } from "@/lib/sim/engine";
import {
  cardScriptSchema,
  conditionSchema,
  effectOpSchema,
  objectFilterSchema,
  stepSchema,
} from "@/lib/sim/scripts/schema";

describe("issue #484: DSL schema for the new gaps", () => {
  it("accepts turnsStarted, alone and the dynamic battlefield filters", () => {
    const condition: Condition = {
      kind: "turnsStarted",
      whose: "opponent",
      compare: { op: "lt", value: 3 },
    };
    expect(conditionSchema.parse(condition)).toEqual(condition);
    for (const filter of [
      { type: "unit", controller: "friendly", alone: true },
      { type: "battlefield", controller: "enemy", occupied: true },
      { type: "battlefield", occupiedByUnits: "enemy", totalMightBelowSource: "enemy" },
    ] satisfies ObjectFilter[]) {
      expect(objectFilterSchema.parse(filter)).toEqual(filter);
    }
    expect(conditionSchema.safeParse({ kind: "turnsStarted", whose: "they" }).success).toBe(false);
    expect(objectFilterSchema.safeParse({ type: "unit", alone: "yes" }).success).toBe(false);
  });

  it("accepts source-typed restrictions and the new restriction actions", () => {
    for (const op of [
      { kind: "restriction", action: "ready", sourceType: "spellOrAbility" },
      { kind: "restriction", action: "revealHidden", at: "here" },
      { kind: "restriction", action: "dealCombatDamage" },
    ]) {
      expect(effectOpSchema.parse(op)).toEqual(op);
    }
    expect(
      effectOpSchema.safeParse({ kind: "restriction", action: "ready", sourceType: "rules" })
        .success,
    ).toBe(false);
  });

  it("accepts the global prevent with a source-type/combat filter and rejects ambiguity", () => {
    const globalPrevent = {
      kind: "prevent",
      all: true,
      amount: "all",
      sourceType: "spellOrAbility",
      excludeCombat: true,
      duration: "thisTurn",
    };
    expect(stepSchema.parse(globalPrevent)).toEqual(globalPrevent);
    expect(
      stepSchema.safeParse({ kind: "prevent", all: true, target: "self", amount: "all" }).success,
    ).toBe(false);
    expect(stepSchema.safeParse({ kind: "prevent", amount: "all" }).success).toBe(false);
  });

  it("accepts a move destination filter only with to: chosen", () => {
    const move = {
      kind: "move",
      units: "self",
      to: "chosen",
      filter: { type: "battlefield", controller: "enemy", occupied: true },
    };
    expect(stepSchema.parse(move)).toEqual(move);
    expect(
      stepSchema.safeParse({
        kind: "move",
        units: "self",
        to: "base",
        filter: { type: "battlefield" },
      }).success,
    ).toBe(false);
  });

  it("validates a card script using every new field", () => {
    const script = cardScriptSchema.parse({
      name: "Gap Probe",
      abilities: [
        {
          id: "alonePassive",
          kind: "passive",
          condition: { kind: "turnsStarted", whose: "you", compare: { op: "lt", value: 3 } },
          effects: [
            {
              affects: { type: "unit", controller: "friendly", alone: true },
              op: { kind: "modifyMight", amount: 2 },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
      effect: {
        kind: "prevent",
        all: true,
        amount: "all",
        sourceType: "spellOrAbility",
        excludeCombat: true,
      },
    });
    expect(script.abilities).toHaveLength(1);
  });
});
