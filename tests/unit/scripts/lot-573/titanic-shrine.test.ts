import { describe, expect, it } from "vitest";
import { defsOf, driveWith, free, makeGame, namedIn, unitDef } from "./helpers";

const shrine = free("Titanic Shrine");
const small = unitDef("shrine-small", 2);
const big = unitDef("shrine-big", 5);
const filler = unitDef("shrine-filler", 1);
const defs = defsOf(shrine, small, big, filler);

function playUnit(unit: string) {
  const game = makeGame(
    {
      p1: { hand: [unit], base: [shrine.id], mainDeck: Array<string>(4).fill(filler.id) },
      p2: { base: [small.id] },
    },
    defs,
  );
  const hand = game.state.players.p1.hand.length;
  game.play(unit);
  driveWith(game, () => true);
  const [gear] = namedIn(game, "p1", "base", shrine.id);
  return { game, gear: gear!, hand };
}

describe("Titanic Shrine: When you play a unit with Might greater than each other unit on the board, exhaust me to draw 1.", () => {
  it("draws and exhausts for a unit mightier than every other unit", () => {
    const { game, gear, hand } = playUnit(big.id);
    expect(game.state.cards[gear]!.exhausted).toBe(true);
    expect(game.state.players.p1.hand.length).toBe(hand - 1 + 1);
  });

  it("does nothing for a unit that is not the mightiest", () => {
    const { game, gear, hand } = playUnit(small.id);
    expect(game.state.cards[gear]!.exhausted).toBe(false);
    expect(game.state.players.p1.hand.length).toBe(hand - 1);
  });
});
