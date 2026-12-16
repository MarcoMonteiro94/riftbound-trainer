import { describe, expect, it } from "vitest";
import { def, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const spell = free("Show of Strength");
const mighty = free("Jaull-Fish");
const yordle = free("Needlessly Large Yordle");
const poro = def("Daring Poro");
const defs = defsOf(spell, mighty, yordle, poro);

describe("Show of Strength: [Reaction]. Draw 1 for each of your Mighty units", () => {
  it("draws 1 per friendly Mighty unit and ignores non-Mighty and enemy units", () => {
    const game = makeGame(
      {
        p1: {
          hand: [spell.id],
          base: [mighty.id, yordle.id, poro.id],
          mainDeck: Array<string>(5).fill(poro.id),
        },
        p2: { base: [mighty.id], mainDeck: Array<string>(4).fill(poro.id) },
      },
      defs,
    );
    game.play(spell.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(2);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
  });

  it("draws nothing with no friendly Mighty unit", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [poro.id], mainDeck: Array<string>(3).fill(poro.id) } },
      defs,
    );
    game.play(spell.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
  });
});
