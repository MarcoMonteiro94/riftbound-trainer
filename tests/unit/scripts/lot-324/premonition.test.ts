import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, opponentsTurn, resolveAll } from "./helpers";

const spell = free("Premonition");
const gust = free("Gust");
const defs = defsOf(spell, gust);

describe("Premonition: [Reaction]. Draw 3.", () => {
  it("is registered with the Reaction timing and Draw 3", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Premonition")).toBe(true);
    expect(def("Premonition").keywords).toEqual([{ id: "reaction" }]);
    expect(CARD_SCRIPTS["Premonition"]!.effect).toEqual({ kind: "draw", amount: 3 });
  });

  it("draws 3 cards from the Main Deck", () => {
    const game = makeGame(
      {
        p1: {
          hand: [spell.id],
          mainDeck: Array<string>(5).fill(gust.id),
        },
      },
      defs,
    );
    game.play(spell.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(3);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
  });

  it("is a Reaction castable on the opponent's turn", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], mainDeck: Array<string>(5).fill(gust.id) },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    opponentsTurn(game);
    game.play(spell.id, { seat: "p1" });
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(3);
  });
});
