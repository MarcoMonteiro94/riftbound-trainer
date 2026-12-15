import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const temple = free("Kinkou Temple");
const tank = free("Stormclaw Ursine");
const poro = free("Daring Poro");
const defs = defsOf(temple, tank, poro);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Kinkou Temple: Units here with [Tank] have +1 Might.", () => {
  it("is registered with the Tank-here Might passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Kinkou Temple")).toBe(true);
    expect(CARD_SCRIPTS["Kinkou Temple"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here", keyword: "tank" },
          op: { kind: "modifyMight", amount: 1 },
        },
      ],
    });
  });

  it("gives +1 Might only to Tank units at this battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [tank.id, tank.id, poro.id], mainDeck: [] },
        p2: { base: [tank.id], mainDeck: [] },
      },
      defs,
    );
    becomeField(game, 0, "Kinkou Temple", null);
    const [hereTank, homeTank] = namedIn(game, "p1", "base", tank.id);
    const [herePoro] = namedIn(game, "p1", "base", poro.id);
    const [enemyTank] = namedIn(game, "p2", "base", tank.id);
    placeAt(game, 0, "p1", [hereTank!, herePoro!, enemyTank!]);

    const baseMight = tank.might!;
    expect(mightOf(game, hereTank!)).toBe(baseMight + 1);
    expect(mightOf(game, enemyTank!)).toBe(baseMight + 1);
    expect(mightOf(game, herePoro!)).toBe(poro.might!);
    expect(mightOf(game, homeTank!)).toBe(baseMight);
  });
});
