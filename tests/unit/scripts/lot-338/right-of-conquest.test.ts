import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const spell = free("Right of Conquest");
const poro = free("Daring Poro");
const defs = defsOf(spell, poro);

describe("Right of Conquest: draw 1, then draw 1 per battlefield you or allies control", () => {
  it("draws 1 plus 1 per controlled battlefield", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], mainDeck: Array<string>(6).fill(poro.id) } },
      defs,
    );
    const fields = game.state.battlefields.map((bf) => bf.card);
    game.edit((draft) => {
      for (const card of fields) {
        draft.battlefields.find((bf) => bf.card === card)!.controller = "p1";
        draft.cards[card]!.controller = "p1";
      }
    });
    game.play(spell.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(3);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
  });

  it("draws just 1 with no controlled battlefield", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], mainDeck: Array<string>(4).fill(poro.id) } },
      defs,
    );
    game.play(spell.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
  });
});
