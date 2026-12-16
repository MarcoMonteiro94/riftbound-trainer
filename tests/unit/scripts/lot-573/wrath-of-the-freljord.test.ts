import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";
import { mightOf } from "../lot-336/helpers";

const wrath = free("Wrath of the Freljord");
const defs = defsOf(wrath);

describe("Wrath of the Freljord: I enter ready. [Shield 3]", () => {
  it("enters the Base ready, not exhausted", () => {
    const game = makeGame({ p1: { hand: [wrath.id] } }, defs);
    game.play(wrath.id);
    resolveAll(game);
    const [id] = namedIn(game, "p1", "base", wrath.id);
    expect(id).toBeDefined();
    expect(game.state.cards[id!]!.exhausted).toBe(false);
    expect(mightOf(game, id!)).toBeGreaterThan(0);
  });
});
