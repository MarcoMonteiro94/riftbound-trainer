import { describe, expect, it } from "vitest";
import { attackMoves } from "@/lib/sim/ai/turn-planner";
import { applyIntent, DEFAULT_RULES, legalIntents } from "@/lib/sim/engine";
import { def, field, placeAt, type Game } from "../scripts/lot-387/helpers";
import { board, POSITION_DEFS } from "./position-bank";

const skulker = def("Shipyard Skulker");
const sergeant = def("Vanguard Sergeant");

const movesTo = (game: Game, index: 0 | 1) => {
  const legal = legalIntents(game.state, "p1", POSITION_DEFS);
  return attackMoves(game.state, "p1", legal, POSITION_DEFS, DEFAULT_RULES).filter(
    (intent) =>
      intent.type === "standardMove" &&
      intent.destination.kind === "battlefield" &&
      intent.destination.id === field(game, index).card,
  );
};
const sizes = (game: Game, index: 0 | 1) =>
  movesTo(game, index).map((intent) =>
    intent.type === "standardMove" ? intent.unitIds.length : 0,
  );

/** Três Skulkers (3 de Might) na Base; o Sergeant do oponente (4) segura o primeiro campo. */
function setup(): Game {
  const game = board({ base: [skulker.id, skulker.id, skulker.id] }, { base: [sergeant.id] });
  placeAt(game, 0, "p2", [game.state.players.p2.base[0]!]);
  return game;
}

describe("attack candidates of the turn planner (#1499)", () => {
  it("offers everyone and the smallest group that beats the defenders", () => {
    const game = setup();
    expect(sizes(game, 0)).toEqual([3, 2]);
    expect(sizes(game, 1)).toEqual([3, 1]);
  });

  it("only offers moves the engine accepts, including the group it does not list", () => {
    const game = setup();
    for (const intent of [...movesTo(game, 0), ...movesTo(game, 1)]) {
      expect(() => applyIntent(game.state, intent, POSITION_DEFS)).not.toThrow();
    }
  });

  it("offers nothing for a battlefield the seat controls", () => {
    const game = setup();
    placeAt(game, 1, "p1", [game.state.players.p1.base[0]!]);
    expect(movesTo(game, 1)).toEqual([]);
  });
});
