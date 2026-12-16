import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const kadregrin = free("Kadregrin the Infernal");
const sett = free("Sett - Kingpin");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(kadregrin, sett, poro, gust);

describe("Kadregrin the Infernal: draw 1 for each of your Mighty units when played", () => {
  it("draws for every friendly Mighty unit, including itself", () => {
    const game = makeGame(
      {
        p1: {
          hand: [kadregrin.id],
          base: [sett.id, poro.id],
          mainDeck: Array<string>(5).fill(gust.id),
        },
        p2: { base: [sett.id], mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    game.play(kadregrin.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", kadregrin.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
  });

  it("draws only for itself when no other friendly unit is Mighty", () => {
    const game = makeGame(
      {
        p1: { hand: [kadregrin.id], base: [poro.id], mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    game.play(kadregrin.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not count enemy Mighty units", () => {
    const game = makeGame(
      {
        p1: { hand: [kadregrin.id], mainDeck: Array<string>(5).fill(gust.id) },
        p2: { base: [sett.id] },
      },
      defs,
    );
    game.play(kadregrin.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(defs[sett.id]!.might).toBe(5);
  });
});
