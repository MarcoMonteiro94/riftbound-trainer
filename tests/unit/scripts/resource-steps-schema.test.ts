import { describe, expect, it } from "vitest";

import type { Step } from "@/lib/sim/engine";
import { buildScriptMap, cardScriptSchema, stepSchema } from "@/lib/sim/scripts";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

const accepts = (step: unknown) => stepSchema.safeParse(step).success;

describe("the Add step schema (430)", () => {
  it("accepts Energy, Power symbols and universal Power, fixed or bound", () => {
    const valid: readonly Step[] = [
      { kind: "add", energy: 1 },
      { kind: "add", power: ["C"] },
      { kind: "add", power: ["fury", "A"], energy: 2, bind: "added" },
      { kind: "add", universal: { bound: "paid" } },
    ];
    for (const step of valid) expect(accepts(step), JSON.stringify(step)).toBe(true);
  });

  it("rejects an Add of nothing, a negative amount, an unknown symbol or an extra key", () => {
    expect(accepts({ kind: "add" })).toBe(false);
    expect(accepts({ kind: "add", energy: -1 })).toBe(false);
    expect(accepts({ kind: "add", power: [] })).toBe(false);
    expect(accepts({ kind: "add", power: ["X"] })).toBe(false);
    expect(accepts({ kind: "add", energy: 1, target: "self" })).toBe(false);
  });

  it("accepts 'Pay any amount of Energy to Add that much [A]' (204.3)", () => {
    expect(
      accepts({
        kind: "payToDo",
        cost: { payAny: { of: "energy", bind: "paid" } },
        step: { kind: "add", universal: { bound: "paid" } },
      }),
    ).toBe(true);
  });
});

describe("the Basic Rune scripts (164.2)", () => {
  it("are six valid scripts in the registry, with [Reaction] Add abilities", () => {
    expect(BASIC_RUNE_SCRIPTS.map((script) => script.name)).toEqual([
      "Body Rune",
      "Calm Rune",
      "Chaos Rune",
      "Fury Rune",
      "Mind Rune",
      "Order Rune",
    ]);
    for (const script of BASIC_RUNE_SCRIPTS) {
      expect(cardScriptSchema.safeParse(script).success).toBe(true);
      expect(CARD_SCRIPTS[script.name]).toEqual(script);
      for (const ability of script.abilities) {
        expect(ability).toMatchObject({ kind: "activated", keywords: [{ id: "reaction" }] });
      }
    }
    expect(() => buildScriptMap(BASIC_RUNE_SCRIPTS)).not.toThrow();
  });
});
