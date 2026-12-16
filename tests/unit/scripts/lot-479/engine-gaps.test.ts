import { describe, expect, it } from "vitest";
import { cardScriptSchema, stepSchema } from "@/lib/sim/scripts/schema";
import { dynamicAmountSchema } from "@/lib/sim/scripts/schema/amount";

describe("issue #479: DSL schema coverage for the new gaps", () => {
  it("accepts multiplier, held-point and deal-history dynamic amounts", () => {
    expect(
      dynamicAmountSchema.safeParse({
        multiply: { factor: 2, amount: { countOf: { type: "unit", mighty: true } } },
      }).success,
    ).toBe(true);
    expect(dynamicAmountSchema.safeParse({ heldPointsThisTurn: "you" }).success).toBe(true);
    expect(dynamicAmountSchema.safeParse({ dealtDamageThisTurn: "self" }).success).toBe(true);
    expect(
      dynamicAmountSchema.safeParse({
        countOfSeats: { bound: "playedGold" },
        whose: "opponent",
      }).success,
    ).toBe(true);
    expect(dynamicAmountSchema.safeParse({ multiply: { factor: 0, amount: 1 } }).success).toBe(
      false,
    );
    expect(dynamicAmountSchema.safeParse({ heldPointsThisTurn: "nobody" }).success).toBe(false);
  });

  it("accepts eachPlayer binding the seats that did and rejects unknown keys", () => {
    expect(
      stepSchema.safeParse({
        kind: "eachPlayer",
        bind: "playedGold",
        step: { kind: "may", step: { kind: "draw", amount: 1 } },
      }).success,
    ).toBe(true);
    expect(
      stepSchema.safeParse({
        kind: "eachPlayer",
        bind: "playedGold",
        extra: true,
        step: { kind: "draw", amount: 1 },
      }).success,
    ).toBe(false);
  });

  it("accepts playAgain with a player and cost and rejects unknown fields", () => {
    expect(
      stepSchema.safeParse({
        kind: "playAgain",
        player: { controllerOf: { bound: "target" } },
        cost: { power: ["A"] },
      }).success,
    ).toBe(true);
    expect(
      stepSchema.safeParse({ kind: "playAgain", player: "you", cost: { energy: 1 }, free: true })
        .success,
    ).toBe(false);
  });

  it("accepts dynamic Bonus Damage on a deal while keeping static Bonus Damage positive", () => {
    expect(
      stepSchema.safeParse({
        kind: "deal",
        target: "self",
        amount: 1,
        bonus: { dealtDamageThisTurn: "self" },
      }).success,
    ).toBe(true);
    expect(
      stepSchema.safeParse({ kind: "deal", target: "self", amount: 1, bonus: 0 }).success,
    ).toBe(false);
    expect(
      cardScriptSchema.safeParse({
        name: "Probe",
        abilities: [],
        effect: {
          kind: "eachPlayer",
          bind: "did",
          step: { kind: "playAgain", player: { boundPlayer: { bound: "did" } } },
        },
      }).success,
    ).toBe(true);
  });
});
