/**
 * #1405: Karma - Channeler only sees cards recycled to the Main Deck; a
 * recycled rune is not a card.
 */

import { describe, expect, it } from "vitest";
import { becomeField, conquerWith, def, defsOf, free, makeGame, namedIn, settle } from "./helpers";

const karma = free("Karma - Channeler");
const poro = free("Daring Poro");
const rune = def("Fury Rune");
const sigil = def("Sigil of the Storm");

describe("Karma - Channeler", () => {
  it("does not trigger on a recycled rune", () => {
    const game = makeGame(
      {
        p1: { base: [karma.id, poro.id], runes: [rune.id], mainDeck: [poro.id] },
        p2: { mainDeck: [poro.id] },
      },
      defsOf(karma, poro, rune, sigil),
    );
    becomeField(game, 0, "Sigil of the Storm", null);
    conquerWith(game, namedIn(game, "p1", "base", poro.id));
    settle(game);
    for (let guard = 0; guard < 10 && game.state.pendingDecision !== null; guard += 1) {
      const decision = game.state.pendingDecision;
      expect(decision.kind).toBe("chooseObjects");
      game.decide([(decision.options as string[])[0]!]);
      settle(game);
    }
    expect(namedIn(game, "p1", "runeDeck", rune.id)).toHaveLength(1);
    expect(game.state.chain.items).toHaveLength(0);
    for (const card of Object.values(game.state.cards)) {
      expect(card.counters?.buff ?? 0).toBe(0);
    }
  });
});
