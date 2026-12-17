import { describe, expect, it } from "vitest";
import { scriptMapSchema } from "@/lib/sim/scripts";

const DRAW_1 = { kind: "draw", amount: 1 };

function scriptWithDelayed(delayed: unknown) {
  return {
    name: "Fake Delayed",
    abilities: [],
    effect: { kind: "createDelayed", delayed },
  };
}

describe("unmodelled Delayed paths fail script validation with clear messages (#655)", () => {
  it("rejects a Delayed Activated ability", () => {
    const parsed = scriptMapSchema.safeParse({
      "Fake Delayed": scriptWithDelayed({
        window: { duration: "thisTurn" },
        ability: { id: "d", kind: "activated", cost: {}, effect: DRAW_1 },
      }),
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.message).join("\n")).toMatch(
      /Delayed activated ability is not modelled/,
    );
  });

  it("rejects a Delayed Trigger with a cost", () => {
    const parsed = scriptMapSchema.safeParse({
      "Fake Delayed": scriptWithDelayed({
        window: { duration: "thisTurn" },
        ability: {
          id: "d",
          kind: "triggered",
          trigger: { event: "unitKilled" },
          cost: { energy: 1 },
          effect: DRAW_1,
        },
      }),
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.message).join("\n")).toMatch(
      /Delayed Trigger with a cost is not modelled/,
    );
  });

  it("still accepts the modelled Delayed kinds (trigger without cost, passive, replacement)", () => {
    for (const delayed of [
      {
        window: { duration: "thisTurn", once: true },
        ability: {
          id: "t",
          kind: "triggered",
          trigger: { event: "unitKilled" },
          effect: DRAW_1,
        },
      },
      {
        window: { duration: "thisTurn" },
        ability: {
          id: "p",
          kind: "passive",
          effects: [
            {
              affects: { player: "you" },
              op: { kind: "modifyCost", energy: -1 },
              duration: "thisTurn",
            },
          ],
        },
      },
      {
        window: { duration: "thisTurn", once: true },
        ability: {
          id: "r",
          kind: "replacement",
          event: "kill",
          filter: {},
          mode: "instead",
          replaceWith: [DRAW_1],
        },
      },
    ]) {
      expect(
        scriptMapSchema.safeParse({ "Fake Delayed": scriptWithDelayed(delayed) }).success,
      ).toBe(true);
    }
  });
});
