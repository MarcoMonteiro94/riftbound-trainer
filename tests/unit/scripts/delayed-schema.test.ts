import { describe, expect, it } from "vitest";

import type { Step } from "@/lib/sim/engine";
import {
  delayedAbilitySchema,
  stepSchema,
  validateScript,
  type CardScript,
} from "@/lib/sim/scripts";

const accepts = (step: unknown) => stepSchema.safeParse(step).success;
const delayedOk = (delayed: unknown) => delayedAbilitySchema.safeParse(delayed).success;

const DRAW_1 = { kind: "draw", amount: 1 };
const trigger = (fields: Record<string, unknown> = {}) => ({
  id: "d",
  kind: "triggered",
  trigger: { event: "unitKilled" },
  effect: DRAW_1,
  ...fields,
});
const passive = {
  id: "p",
  kind: "passive",
  effects: [
    { affects: { player: "you" }, op: { kind: "modifyCost", energy: -1 }, duration: "thisTurn" },
  ],
};

describe("createDelayed schema (390–393)", () => {
  it("accepts every window of turns, for a trigger or a passive", () => {
    for (const duration of ["thisTurn", "untilEndOfNextTurn", "untilYourNextTurn", "permanent"]) {
      expect(delayedOk({ window: { duration }, ability: trigger() })).toBe(true);
      expect(delayedOk({ window: { duration }, ability: passive })).toBe(true);
    }
    expect(delayedOk({ window: { duration: "thisTurn", once: true }, ability: trigger() })).toBe(
      true,
    );
    expect(delayedOk({ window: { duration: "thisTurn", once: true }, ability: passive })).toBe(
      true,
    );
    expect(
      delayedOk({
        window: { duration: "thisTurn", once: true, filter: { type: "spell" } },
        ability: passive,
      }),
    ).toBe(true);
  });

  it("rejects a window that is not a span of turns", () => {
    for (const duration of ["whileSourceOnBoard", "thisCombat", "forever"]) {
      expect(delayedOk({ window: { duration }, ability: trigger() })).toBe(false);
    }
  });

  it("rejects what the accepts delayed replacements and rejects delayed trigger costs and limits", () => {
    const replacement = {
      id: "r",
      kind: "replacement",
      event: "kill",
      filter: {},
      mode: "instead",
      replaceWith: [DRAW_1],
    };
    expect(delayedOk({ window: { duration: "thisTurn" }, ability: replacement })).toBe(true);
    expect(
      delayedOk({ window: { duration: "thisTurn" }, ability: trigger({ cost: { energy: 1 } }) }),
    ).toBe(false);
    expect(
      delayedOk({
        window: { duration: "thisTurn" },
        ability: trigger({ limit: { per: "turn", times: 1 } }),
      }),
    ).toBe(false);
    expect(
      delayedOk({
        window: { duration: "thisTurn", filter: { type: "spell" } },
        ability: passive,
      }),
    ).toBe(false);
  });
});

describe("Linked Ability steps (394–398)", () => {
  it("accepts linkObjects on a bound ref and readLinked with a bind", () => {
    expect(accepts({ kind: "linkObjects", linkId: "drive", target: { bound: "b" } })).toBe(true);
    expect(accepts({ kind: "readLinked", linkId: "drive", bind: "units" })).toBe(true);
  });

  it("rejects a missing bind, a filter target or an empty linkId", () => {
    expect(accepts({ kind: "readLinked", linkId: "drive" })).toBe(false);
    expect(accepts({ kind: "linkObjects", linkId: "drive", target: { type: "unit" } })).toBe(false);
    expect(accepts({ kind: "linkObjects", linkId: "", target: { bound: "b" } })).toBe(false);
  });

  it("validateScript: a linked set is read by another ability of the card", () => {
    const script: CardScript = {
      name: "Fake Drive",
      abilities: [
        {
          id: "banish",
          kind: "activated",
          cost: {},
          effect: {
            kind: "sequence",
            steps: [
              { kind: "banish", target: { type: "unit" }, bind: "b" },
              { kind: "linkObjects", linkId: "drive", target: { bound: "b" } },
            ],
          },
        },
        {
          id: "return",
          kind: "activated",
          cost: {},
          effect: {
            kind: "sequence",
            steps: [
              { kind: "readLinked", linkId: "drive", bind: "units" },
              { kind: "returnToHand", target: { bound: "units" } },
            ] as Step[],
          },
        },
      ],
    };
    expect(validateScript(script)).toEqual([]);
  });

  it("validateScript: linkObjects reads a name that must be bound first", () => {
    const script: CardScript = {
      name: "Fake",
      abilities: [
        {
          id: "a",
          kind: "activated",
          cost: {},
          effect: { kind: "linkObjects", linkId: "drive", target: { bound: "nothing" } },
        },
      ],
    };
    expect(validateScript(script)).toEqual([
      { path: "abilities.0.effect.target", message: '"nothing" is used before it is bound' },
    ]);
  });
});
