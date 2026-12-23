/** #1405: Sigil of the Storm recycles a rune and "doesn't choose anything". */

import { describe, expect, it } from "vitest";
import { becomeField, conquerWith, def, defsOf, free, makeGame, namedIn } from "./helpers";

const poro = free("Daring Poro");
const rune = def("Fury Rune");
const sigil = def("Sigil of the Storm");

describe("Sigil of the Storm", () => {
  it("chooses the rune only as it resolves", () => {
    const game = makeGame(
      { p1: { base: [poro.id], runes: [rune.id, rune.id] }, p2: {} },
      defsOf(poro, rune, sigil),
    );
    becomeField(game, 0, "Sigil of the Storm", null);
    conquerWith(game, namedIn(game, "p1", "base", poro.id));
    // The ability is on the Chain with no choice made.
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([(game.state.pendingDecision!.options as string[])[0]!]);
    expect(namedIn(game, "p1", "runeDeck", rune.id)).toHaveLength(1);
  });
});
