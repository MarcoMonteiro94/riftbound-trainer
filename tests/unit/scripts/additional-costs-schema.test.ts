import { describe, expect, it } from "vitest";

import { cardScriptSchema, validateScript, type CardScript } from "@/lib/sim/scripts";

const script = (extra: Record<string, unknown>): CardScript =>
  cardScriptSchema.parse({ name: "Test E1", abilities: [], ...extra });

describe("printed additional costs in the card script schema", () => {
  it("accepts every additional cost part and paid modifier", () => {
    const parsed = script({
      additionalCosts: [
        {
          id: "energy",
          optional: true,
          cost: { energy: 1, power: ["order"] },
          paid: [
            { ignore: { all: true } },
            { discount: { component: "power", amount: 1 } },
            { discount: { component: "energy", fromPaid: "energy" } },
            { discount: { component: "power", fromPaid: "power" } },
          ],
        },
        {
          id: "objects",
          cost: {
            spendXp: 5,
            discard: { count: 1 },
            kill: { count: 1, filter: { type: "unit", controller: "friendly", mighty: true } },
            exhaust: { filter: { type: "unit", controller: "friendly" } },
            recycle: { filter: { type: "gear", controller: "friendly" } },
            returnToHand: { filter: { type: "gear", controller: "friendly" } },
            spendBuff: { filter: { type: "unit", controller: "friendly" } },
          },
          bind: "paid",
        },
      ],
    });
    expect(parsed.additionalCosts).toHaveLength(2);
    expect(validateScript(parsed)).toEqual([]);
  });

  it("rejects an empty additional cost and malformed paid modifiers", () => {
    const base = { name: "Test E1", abilities: [] };
    expect(
      cardScriptSchema.safeParse({ ...base, additionalCosts: [{ id: "x", cost: {} }] }).success,
    ).toBe(false);
    expect(
      cardScriptSchema.safeParse({
        ...base,
        additionalCosts: [{ id: "x", cost: { spendXp: 1 }, paid: [{}] }],
      }).success,
    ).toBe(false);
    expect(
      cardScriptSchema.safeParse({
        ...base,
        additionalCosts: [
          {
            id: "x",
            cost: { spendXp: 1 },
            paid: [{ discount: { amount: 1, fromPaid: "energy" } }],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      cardScriptSchema.safeParse({
        ...base,
        additionalCosts: [
          { id: "x", cost: { kill: { filter: {} }, payAny: { of: "energy", bind: "x" } } },
        ],
      }).success,
    ).toBe(false);
  });

  it("checks additional cost ids are unique and binds are available to the play effect", () => {
    const duplicate = script({
      additionalCosts: [
        { id: "same", cost: { spendXp: 1 } },
        { id: "same", cost: { spendXp: 2 } },
      ],
    });
    expect(validateScript(duplicate).map((issue) => issue.path)).toEqual(["additionalCosts.1.id"]);

    const bound = script({
      additionalCosts: [{ id: "kill", cost: { kill: { filter: { type: "unit" } } }, bind: "dead" }],
      effect: { kind: "kill", target: { bound: "dead" } },
    });
    expect(validateScript(bound)).toEqual([]);

    const unbound = script({
      additionalCosts: [{ id: "kill", cost: { kill: { filter: { type: "unit" } } } }],
      effect: { kind: "kill", target: { bound: "dead" } },
    });
    expect(validateScript(unbound).map((issue) => issue.path)).toEqual(["effect.target"]);
  });

  it("accepts paidAdditional and ifYouDid additional in effects and choose conditions", () => {
    const parsed = script({
      additionalCosts: [{ id: "discard", optional: true, cost: { discard: { count: 1 } } }],
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            condition: { kind: "paidAdditional", id: "discard" },
            filter: { type: "unit" },
            count: { exact: 1 },
            bind: "target",
          },
          {
            kind: "ifYouDid",
            additional: "discard",
            then: { kind: "draw", amount: 2 },
            else: { kind: "draw", amount: 1 },
          },
        ],
      },
    });
    expect(validateScript(parsed)).toEqual([]);

    const plainIfYouDid = script({
      effect: { kind: "ifYouDid", then: { kind: "draw", amount: 1 } },
    });
    expect(validateScript(plainIfYouDid).map((issue) => issue.path)).toEqual(["effect"]);
  });
});
