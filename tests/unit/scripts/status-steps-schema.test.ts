import { describe, expect, it } from "vitest";

import { DURATIONS, EFFECT_DURATIONS, type Step } from "@/lib/sim/engine";
import { durationSchema, effectDurationSchema, stepSchema } from "@/lib/sim/scripts";

const accepts = (step: unknown) => stepSchema.safeParse(step).success;

/** One valid step of each status kind. */
const VALID: readonly Step[] = [
  { kind: "exhaust", target: "self" },
  { kind: "ready", target: { bound: "chosen" } },
  { kind: "stun", target: { type: "unit", controller: "enemy" }, bind: "stunned" },
  { kind: "buff", target: "self" },
  { kind: "addCounter", target: "self", counter: "charge", amount: 2 },
  { kind: "removeCounter", target: "self", amount: { countOf: { type: "unit" } } },
  { kind: "spendCounter", target: "self", counter: "buff", amount: 1 },
  { kind: "gainXp", amount: 2 },
  { kind: "gainXp", amount: 1, player: "opponent" },
  { kind: "spendXp", amount: 3 },
  { kind: "channel", amount: 1, exhausted: true },
  { kind: "giveMight", target: "self", amount: -2, duration: "thisTurn" },
  { kind: "giveMight", target: "self", amount: -2, duration: "thisTurn", min: 1 },
  { kind: "giveMight", target: "self", amount: 3, duration: "thisTurn", max: 5 },
  { kind: "buffBonus", amount: 1, duration: "thisTurn" },
  { kind: "giveMight", target: "self", amount: { bound: "n" }, duration: "thisCombat" },
  { kind: "grantKeyword", target: "self", keyword: "assault", value: 2, duration: "thisTurn" },
  { kind: "grantKeyword", target: "self", keyword: "shield" },
  { kind: "grantKeyword", target: "self", keyword: "equip", value: { energy: 1 } },
  { kind: "double", attribute: "might", target: "self", duration: "thisTurn" },
  { kind: "swapMight", target: { bound: "units" }, duration: "thisTurn" },
];

describe("status step schemas", () => {
  it("accept one valid step of each kind", () => {
    for (const step of VALID) expect(stepSchema.parse(step)).toEqual(step);
  });

  it("are strict", () => {
    for (const step of VALID) expect(accepts({ ...step, extra: 1 })).toBe(false);
  });

  it("reject a Buff placed with addCounter (427.1.b)", () => {
    expect(accepts({ kind: "addCounter", target: "self", counter: "buff", amount: 1 })).toBe(false);
  });

  it("reject an amount the step cannot fix (up to, any) and a negative XP", () => {
    expect(accepts({ kind: "gainXp", amount: { upTo: 2 } })).toBe(false);
    expect(accepts({ kind: "spendXp", amount: "any" })).toBe(false);
    expect(accepts({ kind: "gainXp", amount: -1 })).toBe(false);
  });

  it("accept the durations of #58 and reject an unknown one", () => {
    for (const duration of ["untilEndOfNextTurn", "untilYourNextTurn", "whileSourceOnBoard"]) {
      expect(accepts({ kind: "giveMight", target: "self", amount: 1, duration })).toBe(true);
      expect(accepts({ kind: "double", attribute: "might", target: "self", duration })).toBe(true);
      expect(accepts({ kind: "swapMight", target: "self", duration })).toBe(true);
      expect(accepts({ kind: "grantKeyword", target: "self", keyword: "assault", duration })).toBe(
        true,
      );
    }
    expect(accepts({ kind: "giveMight", target: "self", amount: 1, duration: "forever" })).toBe(
      false,
    );
  });

  it("reject a cost as the value of a summing keyword", () => {
    expect(
      accepts({ kind: "grantKeyword", target: "self", keyword: "assault", value: { energy: 1 } }),
    ).toBe(false);
  });

  it("reject doubling anything but Might", () => {
    expect(
      accepts({ kind: "double", attribute: "energy", target: "self", duration: "thisTurn" }),
    ).toBe(false);
  });
});

describe("durations: the DSL and ContinuousEffect agree (#24)", () => {
  it("every effect duration is a DSL duration, and thisCombat is one", () => {
    expect(DURATIONS).toContain("thisCombat");
    for (const duration of EFFECT_DURATIONS) expect(DURATIONS).toContain(duration);
    expect(effectDurationSchema.options).toEqual([...DURATIONS]);
    expect(durationSchema.safeParse("thisCombat").success).toBe(true);
  });
});
