import { describe, expect, it } from "vitest";

import type { Step } from "@/lib/sim/engine";
import { cardScriptSchema, stepSchema, validateScript } from "@/lib/sim/scripts";

const accepts = (step: unknown) => stepSchema.safeParse(step).success;

/** One valid step of each bridge kind (and each form of `deal`). */
const VALID: readonly Step[] = [
  { kind: "deal", target: { type: "unit" }, amount: 3 },
  { kind: "deal", target: { bound: "t" }, amount: { bound: "n" }, bonus: 1, bind: "hit" },
  { kind: "deal", split: { bound: "t" } },
  { kind: "deal", target: { bound: "t" }, amount: 3, bind: "hit", bindLethal: "killed" },
  { kind: "deal", split: { bound: "t" }, bindLethal: "killed" },
  { kind: "prevent", target: { bound: "t" }, amount: 2 },
  { kind: "prevent", target: "self", amount: "all", duration: "untilEndOfNextTurn" },
  { kind: "move", units: { bound: "u" }, to: { bound: "b" } },
  { kind: "move", units: { type: "unit", controller: "friendly" }, to: "base" },
  { kind: "move", units: "self", to: "here" },
  { kind: "move", units: "self", to: "chosen" },
  { kind: "move", units: { bound: "u" }, to: { locationOf: { bound: "other" } } },
  { kind: "move", units: "self", to: { type: "battlefield", battlefieldStatus: "open" } },
  { kind: "gainControl", target: { bound: "t" } },
  { kind: "gainControl", target: "self", player: { boundPlayer: { bound: "chosen" } } },
  { kind: "gainPoint" },
  { kind: "gainPoint", amount: 2, player: "opponent" },
];

describe("bridge step schemas (#68)", () => {
  it("accept one valid step of each kind", () => {
    for (const step of VALID) expect(stepSchema.parse(step)).toEqual(step);
  });

  it("are strict", () => {
    for (const step of VALID) expect(accepts({ ...step, extra: 1 })).toBe(false);
  });

  it("a deal has a target and an amount, or a split: nothing else", () => {
    expect(accepts({ kind: "deal" })).toBe(false);
    expect(accepts({ kind: "deal", target: "self" })).toBe(false);
    expect(accepts({ kind: "deal", amount: 3 })).toBe(false);
    expect(accepts({ kind: "deal", split: { bound: "t" }, amount: 3 })).toBe(false);
    expect(accepts({ kind: "deal", split: { bound: "t" }, target: "self", amount: 3 })).toBe(false);
  });

  it("a split deal takes no bonus of its own (715.3)", () => {
    expect(accepts({ kind: "deal", split: { bound: "t" }, bonus: 1 })).toBe(false);
  });

  it("Bonus Damage is a positive whole number (714.1)", () => {
    for (const bonus of [0, -1, 1.5]) {
      expect(accepts({ kind: "deal", target: "self", amount: 1, bonus })).toBe(false);
    }
  });

  it("a Prevent Value is positive or 'all' (438.1.b.1.b)", () => {
    expect(accepts({ kind: "prevent", target: "self", amount: 0 })).toBe(false);
    expect(accepts({ kind: "prevent", target: "self", amount: "some" })).toBe(false);
    expect(accepts({ kind: "prevent", target: "self", amount: 1, duration: "thisCombat" })).toBe(
      false,
    );
  });

  it("a deal takes a number known when it runs: no 'up to', no 'any'", () => {
    expect(accepts({ kind: "deal", target: "self", amount: "any" })).toBe(false);
    expect(accepts({ kind: "deal", target: "self", amount: { upTo: 2 } })).toBe(false);
    expect(accepts({ kind: "deal", target: "self", amount: { countOf: { type: "unit" } } })).toBe(
      true,
    );
  });

  it("gainPoint takes a positive amount", () => {
    expect(accepts({ kind: "gainPoint", amount: 0 })).toBe(false);
  });
});

const card = (steps: readonly object[], extra: object = {}) =>
  cardScriptSchema.parse({
    name: "Card",
    abilities: [],
    effect: { kind: "sequence", steps },
    ...extra,
  });

describe("bridge steps in a script", () => {
  const choose = { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t" };

  it("a split deal reads the name of an earlier split step", () => {
    const ok = card([
      { kind: "split", filter: { type: "unit" }, total: 3, bind: "t" },
      { kind: "deal", split: { bound: "t" } },
    ]);
    expect(validateScript(ok)).toEqual([]);
    const missing = card([{ kind: "deal", split: { bound: "t" } }]);
    expect(validateScript(missing)).toMatchObject([{ message: '"t" is used before it is bound' }]);
  });

  it("a deal, a move and a gainControl read what an earlier step bound", () => {
    expect(
      validateScript(
        card([
          choose,
          { kind: "deal", target: { bound: "t" }, amount: 1 },
          { kind: "move", units: { bound: "t" }, to: "base" },
          { kind: "gainControl", target: { bound: "t" } },
        ]),
      ),
    ).toEqual([]);
    expect(
      validateScript(card([{ kind: "move", units: { bound: "t" }, to: { bound: "b" } }])),
    ).toHaveLength(2);
  });

  it("gainControl names the player who gains control, and reads a bound player (#461)", () => {
    expect(
      validateScript(
        card([
          { kind: "choosePlayer", among: "any", bind: "chosen" },
          {
            kind: "gainControl",
            target: "self",
            player: { boundPlayer: { bound: "chosen" } },
          },
        ]),
      ),
    ).toEqual([]);
    expect(
      validateScript(
        card([
          { kind: "gainControl", target: "self", player: { boundPlayer: { bound: "missing" } } },
        ]),
      ),
    ).toMatchObject([{ message: '"missing" is used before it is bound' }]);
    expect(
      accepts({ kind: "gainControl", target: "self", player: { boundPlayer: { bound: "x" } } }),
    ).toBe(true);
    expect(accepts({ kind: "gainControl", target: "self", player: "anyone" })).toBe(false);
  });

  it('"If this kills it": dealtLethal reads what a deal bound in bindLethal (#148)', () => {
    const lethal = { kind: "dealtLethal", bound: "killed" };
    const deal = { kind: "deal", target: { bound: "t" }, amount: 3, bindLethal: "killed" };
    const after = { kind: "if", condition: lethal, then: { kind: "draw", amount: 1 } };
    expect(validateScript(card([choose, deal, after]))).toEqual([]);
    // Before the deal that binds it, or with only `bind` (that is a different name), it is unbound.
    expect(validateScript(card([choose, after, deal]))).toMatchObject([
      { message: '"killed" is used before it is bound' },
    ]);
    const onlyHit = { ...deal, bindLethal: undefined, bind: "killed2" };
    expect(validateScript(card([choose, onlyHit, after]))).toMatchObject([
      { message: '"killed" is used before it is bound' },
    ]);
  });

  it("bindLethal and bind take names, and dealtLethal needs one", () => {
    expect(accepts({ kind: "deal", target: "self", amount: 1, bindLethal: "" })).toBe(false);
    expect(accepts({ kind: "deal", target: "self", amount: 1, bindLethal: 2 })).toBe(false);
    expect(
      stepSchema.safeParse({
        kind: "if",
        condition: { kind: "dealtLethal" },
        then: { kind: "draw", amount: 1 },
      }).success,
    ).toBe(false);
  });

  it("bonusDamage must affect a player or the units a filter matches (712)", () => {
    const passive = (affects: unknown) =>
      card([{ kind: "gainPoint" }], {
        abilities: [
          {
            id: "bonus",
            kind: "passive",
            effects: [
              {
                affects,
                op: { kind: "bonusDamage", amount: 1 },
                duration: "whileSourceOnBoard",
              },
            ],
          },
        ],
      });
    expect(validateScript(passive({ player: "you" }))).toEqual([]);
    expect(validateScript(passive({ type: "unit", location: "here" }))).toEqual([]);
    expect(validateScript(passive("self"))).toMatchObject([
      { message: "bonusDamage must affect a player or the units a filter matches" },
    ]);
  });

  it("bonusDamage is a positive whole number", () => {
    const op = (amount: number) => ({ kind: "bonusDamage", amount });
    expect(
      cardScriptSchema.safeParse({
        name: "Card",
        abilities: [
          {
            id: "b",
            kind: "passive",
            effects: [{ affects: { player: "you" }, op: op(0), duration: "permanent" }],
          },
        ],
      }).success,
    ).toBe(false);
  });
});
