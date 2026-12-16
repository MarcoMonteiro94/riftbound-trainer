import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, placeAt, setPool, settle, settleWith } from "./helpers";

const yordle = def("Needlessly Large Yordle");
const poro = def("Daring Poro");
const defs = defsOf(yordle, poro);

function holdForOneTurn(controllers: ("p1" | "p2" | null)[]) {
  const game = makeGame(
    {
      p1: {
        hand: [yordle.id],
        base: [poro.id, poro.id],
        mainDeck: Array<string>(8).fill(poro.id),
      },
      p2: { mainDeck: Array<string>(8).fill(poro.id) },
    },
    defs,
  );
  const poros = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p1", [poros[0]!]);
  placeAt(game, 1, "p1", [poros[1]!]);
  game.edit((draft) => {
    controllers.forEach((controller, index) => {
      draft.battlefields[index]!.controller = controller;
      if (controller !== null)
        draft.cards[draft.battlefields[index]!.card]!.controller = controller;
    });
  });
  // p1 ends, p2 ends, then p1's next Beginning Phase scores the Hold(s).
  game.apply({ type: "endTurn", seat: "p1" });
  settleWith(game, () => []);
  game.apply({ type: "endTurn", seat: "p2" });
  settleWith(game, () => []);
  return game;
}

describe("Needlessly Large Yordle: [Shield 5], [Tank]. I cost [2][calm] less for each point you scored from holding this turn.", () => {
  it("is registered with Shield 5, Tank and the per-held-point Energy and Power discounts", () => {
    expect(CARD_SCRIPTS["Needlessly Large Yordle"]!.keywords).toEqual([
      { id: "shield", value: 5 },
      { id: "tank" },
    ]);
    expect(CARD_SCRIPTS["Needlessly Large Yordle"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: {
              kind: "modifyCost",
              discount: {
                component: "energy",
                amount: { multiply: { factor: 2, amount: { heldPointsThisTurn: "you" } } },
              },
            },
          },
          {
            affects: "self",
            op: {
              kind: "modifyCost",
              discount: {
                component: "power",
                amount: { heldPointsThisTurn: "you" },
              },
            },
          },
        ],
      },
    ]);
  });

  it("discounts [2] Energy and [1 calm] Power for one point scored from holding this turn", () => {
    const game = holdForOneTurn(["p1", "p2"]);
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.turn.phase).toBe("main");
    expect(game.state.players.p1.points).toBe(1);
    expect(game.state.turnCounters.heldPoints.p1).toBe(1);
    setPool(game, 8, { calm: 2 });
    game.play(yordle.id);
    settle(game);
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { calm: 0 } });
    expect(namedIn(game, "p1", "base", yordle.id)).toHaveLength(1);
  });

  it("discounts twice with two points from holding: 6 Energy and 1 Calm Power", () => {
    const game = holdForOneTurn(["p1", "p1"]);
    expect(game.state.players.p1.points).toBe(2);
    expect(game.state.turnCounters.heldPoints.p1).toBe(2);
    setPool(game, 6, { calm: 1 });
    game.play(yordle.id);
    settle(game);
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { calm: 0 } });
    expect(namedIn(game, "p1", "base", yordle.id)).toHaveLength(1);
  });

  it("does not discount points scored from conquering, only from holding", () => {
    const game = holdForOneTurn(["p2", "p2"]);
    expect(game.state.players.p1.points).toBe(0);
    expect(game.state.turnCounters.heldPoints.p1).toBe(0);
    // No discount: it costs its full [10][calm][calm][calm].
    setPool(game, 10, { calm: 3 });
    game.play(yordle.id);
    settle(game);
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { calm: 0 } });
    expect(namedIn(game, "p1", "base", yordle.id)).toHaveLength(1);
  });
});
