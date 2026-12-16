import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const heisho = def("Heisho, Shell of the World");
const deflectUnit: CardDefinition = {
  id: "deflect-unit",
  name: "Deflect Unit",
  type: "unit",
  domains: ["fury"],
  energyCost: 1,
  powerCost: [],
  might: 2,
  tags: [],
  keywords: [{ id: "deflect" }],
};
const bolt: CardDefinition = {
  id: "bolt",
  name: "Bolt",
  type: "spell",
  domains: ["fury"],
  energyCost: 1,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 1 },
    ],
  },
};
const zapper: CardDefinition = {
  id: "zapper",
  name: "Zapper",
  type: "unit",
  domains: ["fury"],
  energyCost: 1,
  powerCost: [],
  might: 2,
  tags: [],
  abilities: [
    {
      id: "shock",
      kind: "activated",
      cost: { energy: 1 },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "target",
          },
          { kind: "deal", target: { bound: "target" }, amount: 1 },
        ],
      },
    },
  ],
};
const defs = defsOf(heisho, deflectUnit, bolt, zapper);

function withHeisho(targetAtField: boolean): { game: Game; target: CardInstanceId } {
  const game = makeGame(
    {
      p1: { hand: [bolt.id], base: [zapper.id] },
      p2: { base: [deflectUnit.id] },
    },
    defs,
  );
  becomeField(game, 0, "Heisho, Shell of the World", "p1");
  const [target] = namedIn(game, "p2", "base", deflectUnit.id);
  if (targetAtField) placeAt(game, 0, "p2", [target!]);
  return { game, target: target! };
}

describe("Heisho, Shell of the World: players ignore [Deflect] paying for spells and abilities choosing something here.", () => {
  it("is registered with ignore-Deflect cost modifiers for both players here", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Heisho, Shell of the World")).toBe(true);
    expect(CARD_SCRIPTS["Heisho, Shell of the World"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: {
              kind: "modifyCost",
              appliesTo: "any",
              choosesTarget: { location: "here" },
              ignoreDeflect: true,
            },
          },
          {
            affects: { player: "opponent" },
            op: {
              kind: "modifyCost",
              appliesTo: "any",
              choosesTarget: { location: "here" },
              ignoreDeflect: true,
            },
          },
        ],
      },
    ]);
  });

  it("ignores Deflect for a spell choosing a unit here", () => {
    const { game, target } = withHeisho(true);
    setPool(game, 1);
    game.play(bolt.id);
    resolveAll(game);
    expect(game.state.cards[target]!.damage).toBe(1);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("does not ignore Deflect for a spell choosing a unit elsewhere", () => {
    const { game } = withHeisho(false);
    setPool(game, 1);
    expect(rejectionOf(() => game.play(bolt.id)).code).toBe("cannot_pay_cost");
  });

  it("ignores Deflect for an activated ability choosing a unit here", () => {
    const { game, target } = withHeisho(true);
    const [zapperId] = namedIn(game, "p1", "base", zapper.id);
    setPool(game, 1);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: zapperId!,
      abilityId: "shock",
    });
    resolveAll(game);
    expect(game.state.cards[target]!.damage).toBe(1);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("does not ignore Deflect for an activated ability choosing a unit elsewhere", () => {
    const { game } = withHeisho(false);
    const [zapperId] = namedIn(game, "p1", "base", zapper.id);
    setPool(game, 1);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: zapperId!,
          abilityId: "shock",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
