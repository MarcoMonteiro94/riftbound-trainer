import { describe, expect, it } from "vitest";
import {
  free,
  defsOf,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  mightOf,
} from "./helpers";

const spell = free("Against the Odds");
const poro = free("Daring Poro");
const defs = defsOf(spell, poro);

describe("Against the Odds: friendly unit at a battlefield gets +2 Might per enemy unit there", () => {
  it("gives +2 Might this turn for each enemy unit at that battlefield only", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [poro.id] },
        p2: { base: [poro.id, poro.id, poro.id] },
      },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    const enemies = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [friendly!, enemies[0]!, enemies[1]!]);
    placeAt(game, 1, "p1", [enemies[2]!]);
    const before = mightOf(game, friendly!);
    game.play(spell.id);
    resolveAll(game);
    expect(mightOf(game, friendly!)).toBe(before + 4);
    expect(mightOf(game, enemies[2]!)).toBe(2);
  });

  it("rejects a play with no friendly unit at a battlefield (a friendly unit at the Base is not a legal target)", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [poro.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemy!]);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });
});
