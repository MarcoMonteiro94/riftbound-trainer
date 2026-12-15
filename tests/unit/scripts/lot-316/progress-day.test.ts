import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cast, defsOf, free, makeGame, namedIn } from "./helpers";

const progress = free("Progress Day");
const gust = free("Gust");
const defs = defsOf(progress, gust);

describe("Progress Day: Draw 4.", () => {
  it("is registered and draws 4", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Progress Day")).toBe(true);
    const game = makeGame(
      {
        p1: {
          hand: [progress.id],
          mainDeck: [gust.id, gust.id, gust.id, gust.id, gust.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defs,
    );
    cast(game, progress.id);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(4);
    expect(namedIn(game, "p1", "mainDeck", gust.id)).toHaveLength(1);
  });

  it("draws what it can from a short deck", () => {
    const game = makeGame({ p1: { hand: [progress.id], mainDeck: [gust.id] } }, defs);
    cast(game, progress.id);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toEqual([]);
  });
});
