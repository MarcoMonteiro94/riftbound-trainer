import { describe, expect, it } from "vitest";
import { cardScriptSchema, effectOpSchema, stepSchema } from "@/lib/sim/scripts/schema";
import { validateScript } from "@/lib/sim/scripts/validate";

const card = (op: unknown, affects: unknown = "self") => ({
  name: "Gap Probe",
  abilities: [
    {
      id: "probe",
      kind: "passive",
      effects: [
        {
          affects,
          op,
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
});

describe("issue #436: new DSL fields", () => {
  it("accepts the new modifyCost scopes and rejects nonsense combinations", () => {
    expect(
      effectOpSchema.safeParse({
        kind: "modifyCost",
        appliesTo: "activated",
        abilityKeyword: "empower",
        discount: { component: "either", amount: 1 },
      }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({
        kind: "modifyCost",
        appliesTo: "activated",
        firstPlayedThisTurn: { type: "gear", controller: "friendly" },
        discount: { amount: 1 },
      }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({
        kind: "modifyCost",
        sourceType: "spell",
        choosesTarget: { type: "unit", controller: "friendly", location: "here" },
        discount: { component: "power", amount: 1 },
      }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({
        kind: "modifyCost",
        appliesTo: "repeat",
        abilityKeyword: "empower",
        discount: { amount: 1 },
      }).success,
    ).toBe(false);
    expect(
      effectOpSchema.safeParse({
        kind: "modifyCost",
        appliesTo: "repeat",
        firstPlayedThisTurn: { type: "gear" },
        discount: { amount: 1 },
      }).success,
    ).toBe(false);
    expect(
      effectOpSchema.safeParse({
        kind: "modifyCost",
        choosesTarget: { type: "unit", controller: "anyone" },
        discount: { amount: 1 },
      }).success,
    ).toBe(false);
  });

  it("accepts grantActivatedAbilities and validates its filter", () => {
    const op = {
      kind: "grantActivatedAbilities",
      from: { type: ["legend", "unit", "gear"], controller: "friendly" },
      exhaust: true,
    };
    expect(effectOpSchema.safeParse(op).success).toBe(true);
    expect(validateScript(cardScriptSchema.parse(card(op, "self")))).toEqual([]);
    expect(effectOpSchema.safeParse({ kind: "grantActivatedAbilities" }).success).toBe(false);
    expect(
      effectOpSchema.safeParse({ kind: "grantActivatedAbilities", from: { type: "spell" } })
        .success,
    ).toBe(true);
  });

  it("accepts add with a player expression and rejects unknown players", () => {
    expect(stepSchema.safeParse({ kind: "add", energy: 1, player: "you" }).success).toBe(true);
    expect(stepSchema.safeParse({ kind: "add", energy: 1, player: "opponent" }).success).toBe(true);
    expect(stepSchema.safeParse({ kind: "add", energy: 1, player: "eventPlayer" }).success).toBe(
      true,
    );
    expect(
      stepSchema.safeParse({ kind: "add", energy: 1, player: { ownerOf: { bound: "x" } } }).success,
    ).toBe(true);
    expect(stepSchema.safeParse({ kind: "add", energy: 1, player: "attacker" }).success).toBe(
      false,
    );
  });
});
