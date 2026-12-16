import { describe, expect, it } from "vitest";

import { amountSchema, conditionSchema, objectFilterSchema } from "@/lib/sim/scripts";

describe("DSL schemas read by the evaluator", () => {
  it("no filter can ask for Contested (190.3.d)", () => {
    expect(objectFilterSchema.safeParse({ contested: true }).success).toBe(false);
    expect(objectFilterSchema.safeParse({ battlefieldStatus: "contested" }).success).toBe(false);
    expect(conditionSchema.safeParse({ kind: "contested" }).success).toBe(false);
    expect(
      conditionSchema.safeParse({ kind: "source", filter: { location: "here", contested: true } })
        .success,
    ).toBe(false);
  });

  it("accepts occupied, uncontrolled and open (170.11), Mighty and an explicit zone", () => {
    for (const status of ["occupied", "uncontrolled", "open"]) {
      expect(objectFilterSchema.parse({ battlefieldStatus: status })).toEqual({
        battlefieldStatus: status,
      });
    }
    expect(objectFilterSchema.parse({ type: "unit", zone: "hand", mighty: true })).toEqual({
      type: "unit",
      zone: "hand",
      mighty: true,
    });
    expect(objectFilterSchema.parse({ zone: "mainDeck" })).toEqual({ zone: "mainDeck" });
    expect(objectFilterSchema.safeParse({ zone: "deck" }).success).toBe(false);
  });

  it("accepts `at` (the battlefields a step bound) and rejects a non-reference", () => {
    expect(objectFilterSchema.parse({ type: "unit", at: { bound: "field" } })).toEqual({
      type: "unit",
      at: { bound: "field" },
    });
    expect(objectFilterSchema.safeParse({ at: "battlefield" }).success).toBe(false);
  });

  it("accepts the new conditions and countOf", () => {
    const compare = { op: "gte", value: 2 };
    for (const condition of [
      { kind: "youPlayedAnotherCardThisTurn" },
      { kind: "handSize", whose: "you", compare },
      { kind: "points", whose: "opponent", compare },
      { kind: "dealtLethal", bound: "killed" },
      {
        kind: "sumMight",
        filter: { type: "unit", controller: "friendly", self: false },
        compare,
      },
    ]) {
      expect(conditionSchema.parse(condition)).toEqual(condition);
    }
    expect(conditionSchema.safeParse({ kind: "sumMight", compare }).success).toBe(false);
    expect(conditionSchema.safeParse({ kind: "handSize", whose: "me", compare }).success).toBe(
      false,
    );
    expect(amountSchema.parse({ countOf: { type: "unit", controller: "enemy" } })).toEqual({
      countOf: { type: "unit", controller: "enemy" },
    });
    expect(amountSchema.safeParse({ countOf: { contested: true } }).success).toBe(false);
  });
});

describe("atEventBattlefield", () => {
  it("is a filter field that only accepts true", () => {
    expect(objectFilterSchema.parse({ atEventBattlefield: true })).toEqual({
      atEventBattlefield: true,
    });
    expect(objectFilterSchema.safeParse({ atEventBattlefield: false }).success).toBe(false);
  });
});
