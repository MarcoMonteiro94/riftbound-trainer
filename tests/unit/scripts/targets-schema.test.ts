import { describe, expect, it } from "vitest";

import type { Step } from "@/lib/sim/engine";
import { cardScriptSchema, effectOpSchema, stepSchema, validateScript } from "@/lib/sim/scripts";

const accepts = (step: unknown) => stepSchema.safeParse(step).success;
const ENEMY_UNIT = { type: "unit", controller: "enemy" } as const;

describe("target step schemas (355.6–355.14)", () => {
  it("accept choose with each count, and split", () => {
    const valid: readonly Step[] = [
      { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "t" },
      { kind: "choose", filter: ENEMY_UNIT, count: { upTo: 2 }, bind: "t" },
      { kind: "choose", filter: { type: "gear" }, count: "anyNumber", bind: "t" },
      { kind: "split", filter: ENEMY_UNIT, total: 3, bind: "t" },
      { kind: "split", filter: ENEMY_UNIT, total: 3, upTo: 2, bind: "t" },
    ];
    for (const step of valid) expect(accepts(step), JSON.stringify(step)).toBe(true);
  });

  it("need a bind, a positive count and no extra field", () => {
    expect(accepts({ kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 } })).toBe(false);
    expect(accepts({ kind: "choose", filter: ENEMY_UNIT, count: { exact: 0 }, bind: "t" })).toBe(
      false,
    );
    expect(
      accepts({ kind: "choose", filter: ENEMY_UNIT, count: { upTo: 1, exact: 1 }, bind: "t" }),
    ).toBe(false);
    expect(
      accepts({ kind: "choose", filter: ENEMY_UNIT, count: "anyNumber", bind: "t", extra: 1 }),
    ).toBe(false);
  });

  it("reject a split among more targets than its amount (355.14.c)", () => {
    expect(accepts({ kind: "split", filter: ENEMY_UNIT, total: 2, upTo: 3, bind: "t" })).toBe(
      false,
    );
  });

  it("bind a name the later steps read", () => {
    const script = cardScriptSchema.parse({
      name: "Test Spell",
      abilities: [],
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: ENEMY_UNIT, count: { exact: 1 }, bind: "t" },
          { kind: "exhaust", target: { bound: "t" } },
        ],
      },
    });
    expect(validateScript(script)).toEqual([]);
  });
});

describe("untargetable (757.1)", () => {
  it('takes an optional `by: "enemy"`', () => {
    expect(effectOpSchema.safeParse({ kind: "untargetable" }).success).toBe(true);
    expect(effectOpSchema.safeParse({ kind: "untargetable", by: "enemy" }).success).toBe(true);
    expect(effectOpSchema.safeParse({ kind: "untargetable", by: "friendly" }).success).toBe(false);
  });
});
