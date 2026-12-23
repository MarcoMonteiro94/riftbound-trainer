/** #1405: Keeper of Masks copies in a Reflexive Trigger ("then do this"). */

import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, resolveAll } from "../lot-329/helpers";

const keeper = free("Keeper of Masks");
const gust = free("Gust");
const defs = defsOf(keeper, gust);

/** Passes Priority once per player: the top item of the Chain resolves. */
const resolveTop = (game: ReturnType<typeof makeGame>) => game.passBoth();

describe("Keeper of Masks", () => {
  it("Keeper of Masks: the two Reflections become copies only in the Reflexive Trigger", () => {
    const game = makeGame({ p1: { hand: [keeper.id] } }, defs);
    game.play(keeper.id);
    resolveTop(game);
    const copies = () =>
      game.state.players.p1.base.filter((id) => game.state.cards[id]!.defId === keeper.id);
    expect(game.state.players.p1.base).toHaveLength(3);
    expect(copies()).toHaveLength(1);
    expect(game.state.chain.items).toHaveLength(1);
    resolveAll(game);
    expect(copies()).toHaveLength(3);
  });
});
