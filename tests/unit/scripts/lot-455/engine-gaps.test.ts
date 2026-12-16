import { describe, expect, it } from "vitest";
import { moveCard, moveGears, type CardDefinition } from "@/lib/sim/engine";
import { cardScriptSchema, effectOpSchema } from "@/lib/sim/scripts/schema";
import { validateScript } from "@/lib/sim/scripts";
import { defsOf, makeGame, namedIn, resolveAll } from "./helpers";

describe("issue #455: new DSL fields", () => {
  it("accepts anyNumber object costs and perPaid discounts, and rejects mixed discount sources", () => {
    const parsed = cardScriptSchema.parse({
      name: "Any Number Test",
      abilities: [],
      additionalCosts: [
        {
          id: "buffs",
          optional: true,
          cost: { spendBuff: { count: "anyNumber", filter: { type: "unit" } } },
          paid: [{ discount: { component: "power", perPaid: 1 } }],
        },
      ],
    });
    expect(parsed.additionalCosts).toHaveLength(1);
    expect(validateScript(parsed)).toEqual([]);
    expect(
      cardScriptSchema.safeParse({
        name: "Bad Discount",
        abilities: [],
        additionalCosts: [
          {
            id: "x",
            cost: { kill: { count: "anyNumber", filter: { type: "unit" } } },
            paid: [{ discount: { amount: 1, perPaid: 1 } }],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      cardScriptSchema.safeParse({
        name: "Bad Count",
        abilities: [],
        additionalCosts: [
          {
            id: "x",
            cost: { kill: { count: 0, filter: { type: "unit" } } },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("accepts modifyCost scoped to optionalAdditional costs with an either discount", () => {
    const op = {
      kind: "modifyCost",
      appliesTo: "optionalAdditional",
      discount: { component: "either", amount: 1 },
    };
    expect(effectOpSchema.safeParse(op).success).toBe(true);
    expect(effectOpSchema.safeParse({ ...op, abilityKeyword: "empower" }).success).toBe(false);
  });
});

const gear: CardDefinition = {
  id: "move-gear-test",
  name: "Move Gear Test",
  type: "gear",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};

const unit: CardDefinition = {
  id: "other-unit-test",
  name: "Other Unit Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};

const moveToBase: CardDefinition = {
  id: "move-gear-to-base-test",
  name: "Move Gear To Base Test",
  type: "spell",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "gear", controller: "friendly" },
        count: { exact: 1 },
        bind: "gear",
      },
      { kind: "move", units: { bound: "gear" }, to: "base" },
    ],
  },
};

const defs = defsOf(gear, unit, moveToBase);

describe("issue #455: the move step moves gear between Base and battlefield", () => {
  it("moves a friendly gear from the Base to a battlefield's gear slot, keeping its id", () => {
    const game = makeGame({ p1: { base: [gear.id, unit.id] } }, defs);
    const [gearId] = namedIn(game, "p1", "base", gear.id);
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      moveGears(
        draft,
        [gearId!],
        { kind: "battlefield", id: field },
        { cause: "effect", defs: game.defs },
      );
    });
    expect(game.state.battlefields[0]!.gear).toEqual([gearId!]);
    expect(game.state.battlefields[0]!.units).toEqual([]);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(0);
    expect(game.state.cards[gearId!]).toBeDefined();
  });

  it("moves a gear from a battlefield back to its controller's Base", () => {
    const game = makeGame({ p1: { hand: [moveToBase.id], base: [gear.id, unit.id] } }, defs);
    const [gearId] = namedIn(game, "p1", "base", gear.id);
    game.edit((draft) => {
      moveCard(draft, gearId!, { zone: "battlefield", battlefield: 0, slot: "gear" });
    });
    expect(game.state.battlefields[0]!.gear).toEqual([gearId!]);
    game.play(moveToBase.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", gear.id)).toEqual([gearId!]);
    expect(game.state.battlefields[0]!.gear).toEqual([]);
  });
});
