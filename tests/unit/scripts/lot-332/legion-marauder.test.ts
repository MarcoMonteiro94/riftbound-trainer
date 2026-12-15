import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const marauder = free("Legion Marauder");
const defs = defsOf(marauder);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function empower(game: Game, id: string, costChoice = 0) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id as never,
    abilityId: "kw:empower:0",
    costChoice,
  });
}

describe("Legion Marauder: [Empower] [1] or [body]. [Empowered][>] I have +1 Might.", () => {
  it("is registered with either base cost and the Empowered +1 Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Legion Marauder")).toBe(true);
    expect(CARD_SCRIPTS["Legion Marauder"]!.keywords?.[0]).toEqual({
      id: "empower",
      value: { energy: 1 },
      alternativeCosts: [{ power: ["body"] }],
    });
    expect(CARD_SCRIPTS["Legion Marauder"]!.keywords?.[1]).toMatchObject({
      id: "empowered",
      ability: {
        kind: "passive",
        effects: [{ affects: "self", op: { kind: "modifyMight", amount: 1 } }],
      },
    });
  });

  it("empowers for 1 Energy or 1 Body and gains +1 Might", () => {
    const energyGame = makeGame({ p1: { base: [marauder.id] } }, defs);
    const [unit] = namedIn(energyGame, "p1", "base", marauder.id);
    energyGame.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.body = 1;
    });
    empower(energyGame, unit!, 0);
    resolveAll(energyGame);
    expect(energyGame.state.cards[unit!]!.empowered).toBe(true);
    expect(energyGame.state.runePools.p1.energy).toBe(0);
    expect(energyGame.state.runePools.p1.power.body).toBe(1);
    expect(mightOf(energyGame, unit!)).toBe(3);

    const bodyGame = makeGame({ p1: { base: [marauder.id] } }, defs);
    const [bodyUnit] = namedIn(bodyGame, "p1", "base", marauder.id);
    bodyGame.edit((draft) => {
      draft.runePools.p1.power.body = 1;
    });
    empower(bodyGame, bodyUnit!, 1);
    resolveAll(bodyGame);
    expect(bodyGame.state.cards[bodyUnit!]!.empowered).toBe(true);
    expect(bodyGame.state.runePools.p1.power.body ?? 0).toBe(0);
    expect(mightOf(bodyGame, bodyUnit!)).toBe(3);
  });

  it("rejects the Empower without either cost and when already Empowered", () => {
    const game = makeGame({ p1: { base: [marauder.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", marauder.id);
    expect(rejectionOf(() => empower(game, unit!)).code).toBe("cannot_pay_cost");

    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.cards[unit!]!.empowered = true;
    });
    expect(rejectionOf(() => empower(game, unit!)).code).toBe("condition_not_met");
  });
});
