/** #1405: Nocturne, "as you look at or reveal me from the top of your deck, you may banish me". */

import { describe, expect, it } from "vitest";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  passUntilDecision,
  resolveAll,
  setPool,
} from "../lot-460/helpers";

const nocturne = def("Nocturne - Horrifying");
const poro = free("Daring Poro");
const gust = free("Gust");
const revealer = {
  id: "reveal-three",
  name: "Reveal Three",
  type: "spell" as const,
  domains: ["chaos" as const],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const script = {
  name: "Reveal Three",
  abilities: [],
  effect: { kind: "reveal", amount: 3, bind: "revealed" },
};

function stage() {
  const game = makeGame(
    { p1: { hand: [revealer.id], mainDeck: [poro.id, nocturne.id, gust.id] }, p2: {} },
    defsOf(nocturne, poro, gust, revealer),
    [script],
  );
  setPool(game, 0, { chaos: 1 });
  game.play(revealer.id);
  passUntilDecision(game);
  return game;
}

describe("Nocturne - Horrifying", () => {
  it("triggers on a reveal, and is banished before it can be played", () => {
    const game = stage();
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    passUntilDecision(game);
    // Declining the play leaves it banished.
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(false);
    resolveAll(game);
    expect(namedIn(game, "p1", "banishment", nocturne.id)).toHaveLength(1);
  });

  it("may then be played from banishment for one Power", () => {
    const game = stage();
    game.decide(true);
    passUntilDecision(game);
    game.decide(true);
    for (let guard = 0; guard < 10; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision?.kind === "chooseLocation") game.decide("base");
      else if (game.state.chain.items.length > 0) game.passBoth();
      else break;
    }
    expect(namedIn(game, "p1", "base", nocturne.id)).toHaveLength(1);
    expect(game.state.runePools.p1.power.chaos).toBe(0);
  });

  it("can be declined, staying in the deck", () => {
    const game = stage();
    game.decide(false);
    resolveAll(game);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
  });
});
