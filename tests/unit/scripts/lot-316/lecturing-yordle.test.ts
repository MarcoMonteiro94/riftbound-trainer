import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cast, defsOf, free, makeGame, namedIn, def } from "./helpers";

const yordle = free("Lecturing Yordle");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(yordle, sergeant, gust, def("Mind Rune"));
const providers = DEFAULT_RULES.effectProviders;

describe("Lecturing Yordle: [Tank]. When you play me, draw 1.", () => {
  it("is registered with Tank", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lecturing Yordle")).toBe(true);
    const game = makeGame({ p1: { base: [yordle.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", yordle.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([{ id: "tank" }]);
  });

  it("draws 1 when played", () => {
    const game = makeGame(
      { p1: { hand: [yordle.id], mainDeck: [gust.id] }, p2: { mainDeck: [gust.id] } },
      defs,
    );
    cast(game, yordle.id);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", yordle.id)).toHaveLength(1);
  });

  it("does not draw when another unit is played", () => {
    const game = makeGame(
      {
        p1: { hand: [sergeant.id], base: [yordle.id], mainDeck: [gust.id] },
        p2: { mainDeck: [gust.id] },
      },
      defs,
    );
    cast(game, sergeant.id);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
