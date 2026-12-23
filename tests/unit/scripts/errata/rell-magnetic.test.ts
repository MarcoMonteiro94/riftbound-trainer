/** #1405: Rell - Magnetic attaches in a Reflexive Trigger only if it played an Equipment. */

import { describe, expect, it } from "vitest";
import { attack, defsOf, free, makeGame, namedIn, placeAt } from "./helpers";

const rell = free("Rell - Magnetic");
const poro = free("Daring Poro");

describe("Rell - Magnetic", () => {
  it("puts no Reflexive Trigger on the Chain without an Equipment", () => {
    const game = makeGame(
      { p1: { base: [rell.id], hand: [poro.id] }, p2: { base: [poro.id] } },
      defsOf(rell, poro),
    );
    placeAt(game, 0, "p2", namedIn(game, "p2", "base", poro.id));
    attack(game, namedIn(game, "p1", "base", rell.id), 0);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    expect(game.state.chain.items).toHaveLength(1);
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
  });
});
