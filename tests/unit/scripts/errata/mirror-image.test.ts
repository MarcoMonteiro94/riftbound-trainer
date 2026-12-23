/** #1405: Mirror Image copies in a Reflexive Trigger ("then do this"). */

import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, resolveAll } from "../lot-329/helpers";

const mirror = free("Mirror Image");
const model = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(mirror, model, gust);

/** Passes Priority once per player: the top item of the Chain resolves. */
const resolveTop = (game: ReturnType<typeof makeGame>) => game.passBoth();

describe("Mirror Image", () => {
  it("Mirror Image: the plain Reflection is on the board while the copy waits", () => {
    const game = makeGame({ p1: { hand: [mirror.id], base: [model.id] } }, defs);
    const [source] = namedIn(game, "p1", "base", model.id);
    game.play(mirror.id);
    resolveTop(game);
    const token = game.state.players.p1.base.find((id) => id !== source)!;
    expect(game.state.cards[token]!.defId).not.toBe(model.id);
    expect(game.state.chain.items).toHaveLength(1);
    resolveAll(game);
    expect(game.state.players.p1.base.map((id) => game.state.cards[id]!.defId)).toEqual([
      model.id,
      model.id,
    ]);
  });
});
