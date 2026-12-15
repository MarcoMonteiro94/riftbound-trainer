import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hasKeyword, keywordValue } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const hawk = free("Solari Sunhawk");
const defs = defsOf(hawk);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function empower(game: Game, id: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id as never,
    abilityId: "kw:empower:0",
  });
}

describe("Solari Sunhawk: Empower [2]; Empowered: +1 Might and Deflect 2.", () => {
  it("is registered with Empower and the Empowered passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Solari Sunhawk")).toBe(true);
    expect(CARD_SCRIPTS["Solari Sunhawk"]!.keywords?.[0]).toEqual({
      id: "empower",
      value: { energy: 2 },
    });
    expect(CARD_SCRIPTS["Solari Sunhawk"]!.keywords?.[1]).toMatchObject({
      id: "empowered",
      ability: {
        kind: "passive",
        effects: [
          { affects: "self", op: { kind: "modifyMight", amount: 1 } },
          { affects: "self", op: { kind: "grantKeyword", keyword: { id: "deflect", value: 2 } } },
        ],
      },
    });
  });

  it("has +1 Might and Deflect 2 only while Empowered", () => {
    const game = makeGame({ p1: { base: [hawk.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", hawk.id);
    expect(mightOf(game, unit!)).toBe(3);
    expect(hasKeyword(game.state, game.defs, unit!, "deflect", providers)).toBe(false);

    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    empower(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(mightOf(game, unit!)).toBe(4);
    expect(hasKeyword(game.state, game.defs, unit!, "deflect", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, unit!, "deflect", providers)).toBe(2);
  });

  it("rejects Empower without its Energy", () => {
    const game = makeGame({ p1: { base: [hawk.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", hawk.id);
    expect(rejectionOf(() => empower(game, unit!)).code).toBe("cannot_pay_cost");
  });
});
