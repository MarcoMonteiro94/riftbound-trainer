import { describe, expect, it } from "vitest";
import type { ObjectFilter } from "@/lib/sim/engine";
import {
  cardScriptSchema,
  effectOpSchema,
  keywordInstanceSchema,
  objectFilterSchema,
  stepSchema,
} from "@/lib/sim/scripts/schema";
import { dynamicAmountSchema } from "@/lib/sim/scripts/schema/amount";

describe("issue #497: DSL schema for the new gaps", () => {
  it("accepts the attachment Might bonus amount and the Move/cost-vs-Might filters", () => {
    expect(dynamicAmountSchema.parse({ attachmentMightOf: "self" })).toEqual({
      attachmentMightOf: "self",
    });
    expect(dynamicAmountSchema.parse({ attachmentMightOf: { bound: "unit" } })).toEqual({
      attachmentMightOf: { bound: "unit" },
    });
    for (const filter of [
      { type: "battlefield", notAtEventLocation: "to" },
      { type: "gear", costAtMostMightOf: "self" },
      { type: "gear", costVsMight: { op: "lt", of: { bound: "unit" }, offset: 1 } },
    ] satisfies ObjectFilter[]) {
      expect(objectFilterSchema.parse(filter)).toEqual(filter);
    }
    expect(
      objectFilterSchema.safeParse({ type: "battlefield", notAtEventLocation: "here" }).success,
    ).toBe(false);
    expect(
      objectFilterSchema.safeParse({ type: "gear", costVsMight: { op: "lt", of: "nobody" } })
        .success,
    ).toBe(false);
  });

  it("accepts printed-cost [Repeat]/[Flow] values and rejects them elsewhere", () => {
    for (const keyword of [
      { id: "repeat", value: { printedCost: true } },
      { id: "flow", value: { printedCost: true } },
    ]) {
      expect(keywordInstanceSchema.parse(keyword)).toEqual(keyword);
    }
    expect(
      keywordInstanceSchema.safeParse({ id: "assault", value: { printedCost: true } }).success,
    ).toBe(false);
    expect(
      stepSchema.safeParse({
        kind: "grantKeyword",
        target: { bound: "spell" },
        keyword: "flow",
        value: { printedCost: true },
        duration: "thisTurn",
      }).success,
    ).toBe(true);
    expect(
      stepSchema.safeParse({
        kind: "grantKeyword",
        target: "self",
        keyword: "assault",
        value: { printedCost: true },
      }).success,
    ).toBe(false);
  });

  it("accepts every new field in a card script and an effect", () => {
    const script = cardScriptSchema.parse({
      name: "Gap Probe",
      abilities: [
        {
          id: "double",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: { kind: "modifyMight", amount: { attachmentMightOf: "self" } },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "gear", costAtMostMightOf: "self" },
              count: { exact: 1 },
              bind: "gear",
            },
            { kind: "kill", target: { bound: "gear" } },
          ],
        },
      },
    });
    expect(script.abilities).toHaveLength(1);
    expect(
      effectOpSchema.safeParse({
        kind: "grantKeyword",
        keyword: { id: "repeat", value: { printedCost: true } },
      }).success,
    ).toBe(true);
  });
});
