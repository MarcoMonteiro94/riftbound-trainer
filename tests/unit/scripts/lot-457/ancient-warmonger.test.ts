import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  keywordValue,
  keywordsOf,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const warmonger = free("Ancient Warmonger");
const enemy: CardDefinition = {
  id: "enemy-1",
  name: "Enemy Test",
  type: "unit",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  might: 1,
  tags: [],
};
const defs = defsOf(warmonger, enemy);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const assaultOf = (game: Game, id: CardInstanceId) =>
  keywordValue(game.state, game.defs, id, "assault", providers);

describe("Ancient Warmonger: [Accelerate]. I have [Assault] equal to the number of enemy units here.", () => {
  it("is registered with Accelerate and a passive dynamic Assault value", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ancient Warmonger")).toBe(true);
    expect(CARD_SCRIPTS["Ancient Warmonger"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Ancient Warmonger"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "grantKeyword",
            keyword: {
              id: "assault",
              value: { countOf: { type: "unit", controller: "enemy", location: "here" } },
            },
          },
        },
      ],
    });
  });

  it("enters ready only when Accelerate is paid", () => {
    const run = (pay: boolean) => {
      const game = makeGame({ p1: { hand: [warmonger.id] } }, defs);
      setPool(game, 1, { chaos: 1 });
      game.play(warmonger.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, pay);
      resolveAll(game);
      const [unit] = namedIn(game, "p1", "base", warmonger.id);
      return game.state.cards[unit!]!.exhausted;
    };
    expect(run(false)).toBe(true);
    expect(run(true)).toBe(false);
  });

  it("attacking with two enemy units here has Assault 2 and +2 Might (6)", () => {
    const game = makeGame(
      { p1: { base: [warmonger.id] }, p2: { base: [enemy.id, enemy.id] } },
      defs,
    );
    const [warmongerId] = namedIn(game, "p1", "base", warmonger.id);
    const enemies = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", enemies);
    expect(mightOf(game, warmongerId!)).toBe(4);
    attack(game, [warmongerId!]);
    expect(assaultOf(game, warmongerId!)).toBe(2);
    expect(mightOf(game, warmongerId!)).toBe(6);
    expect(keywordsOf(game.state, game.defs, warmongerId!, providers)).toContainEqual({
      id: "assault",
      value: 2,
    });
    // One enemy leaves: the dynamic value is read again, now 1.
    game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== enemies[0]);
      draft.battlefields[1]!.units.push(enemies[0]!);
    });
    expect(assaultOf(game, warmongerId!)).toBe(1);
    expect(mightOf(game, warmongerId!)).toBe(5);
  });

  it("has Assault 0 with no enemy units here and no bonus Might outside Combat", () => {
    const game = makeGame({ p1: { base: [warmonger.id] }, p2: { base: [enemy.id] } }, defs);
    const [warmongerId] = namedIn(game, "p1", "base", warmonger.id);
    expect(assaultOf(game, warmongerId!)).toBe(0);
    expect(mightOf(game, warmongerId!)).toBe(4);
  });

  it("is deterministic across replays", () => {
    const run = () => {
      const game = makeGame(
        { p1: { base: [warmonger.id] }, p2: { base: [enemy.id, enemy.id] } },
        defs,
      );
      const [warmongerId] = namedIn(game, "p1", "base", warmonger.id);
      placeAt(game, 0, "p2", namedIn(game, "p2", "base", enemy.id));
      attack(game, [warmongerId!]);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
