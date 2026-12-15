import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
} from "./helpers";

const prison = free("Rune Prison");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(prison, sergeant);

describe("Rune Prison: [Action]. Stun a unit.", () => {
  it("is registered with the printed [Action] timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rune Prison")).toBe(true);
    expect(def("Rune Prison").keywords).toEqual([{ id: "action" }]);
  });

  it("stuns an enemy unit", () => {
    const game = makeGame({ p1: { hand: [prison.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(prison.id);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
  });

  it("can stun a friendly unit", () => {
    const game = makeGame({ p1: { hand: [prison.id], base: [sergeant.id] } }, defs);
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    game.play(prison.id);
    resolveAll(game);
    expect(game.state.cards[friendly!]!.stunned).toBe(true);
  });

  it("rejects a play with no unit and a play on the opponent's turn", () => {
    const empty = makeGame({ p1: { hand: [prison.id] } }, defs);
    expect(rejectionOf(() => empty.play(prison.id)).code).toBe("no_legal_targets");

    const theirTurn = makeGame({ p1: { hand: [prison.id] }, p2: { base: [sergeant.id] } }, defs);
    opponentsTurn(theirTurn);
    expect(rejectionOf(() => theirTurn.play(prison.id)).code).toBe("invalid_timing");
  });
});
