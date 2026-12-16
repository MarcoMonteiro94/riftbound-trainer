import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, unitDef, driveAuto, attack } from "./helpers";

const witness = free("Raving Witness");
const mighty = unitDef("witness-mighty", 5);
const weak = unitDef("witness-weak", 2);
const defs = defsOf(witness, mighty, weak);

function moveWith(top: string) {
  const game = makeGame(
    { p1: { base: [witness.id], mainDeck: [top, mighty.id, mighty.id] } },
    defs,
  );
  const [id] = namedIn(game, "p1", "base", witness.id);
  const hand = game.state.players.p1.hand.length;
  attack(game, [id!]);
  driveAuto(game);
  return { game, hand };
}

describe("Raving Witness: When I move, reveal the top card of your Main Deck. If it's Mighty, draw it. Otherwise, recycle it.", () => {
  it("draws a Mighty top card", () => {
    const { game, hand } = moveWith(mighty.id);
    expect(game.state.players.p1.hand.length).toBe(hand + 1);
    expect(namedIn(game, "p1", "hand", mighty.id)).toHaveLength(1);
  });

  it("recycles a top card that is not Mighty", () => {
    const { game, hand } = moveWith(weak.id);
    expect(game.state.players.p1.hand.length).toBe(hand);
    expect(namedIn(game, "p1", "hand", weak.id)).toHaveLength(0);
    const deck = game.state.players.p1.mainDeck;
    expect(game.state.cards[deck[deck.length - 1]!]!.defId).toBe(weak.id);
  });
});
