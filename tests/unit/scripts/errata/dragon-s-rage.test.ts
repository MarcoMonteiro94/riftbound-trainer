/** #1405: Dragon's Rage, "move an enemy unit. Then do this: …" is a Reflexive Trigger (388). */

import { describe, expect, it } from "vitest";
import { def, defsOf, free, makeGame, only, placeAt } from "./helpers";

const rage = free("Dragon's Rage");
const big = { ...free("Daring Poro"), id: "big", name: "Big", might: 3 };
const small = { ...free("Daring Poro"), id: "small", name: "Small", might: 2 };
const gust = def("Gust");
const deck = Array<string>(8).fill(gust.id);

describe("Dragon's Rage", () => {
  it("opens a response window between the move and the damage", () => {
    const game = makeGame(
      { p1: { hand: [rage.id], mainDeck: deck }, p2: { base: ["big", "small"], mainDeck: deck } },
      defsOf(rage, big, small, gust),
    );
    const moved = only(game, "p2", "base", "big");
    const other = only(game, "p2", "base", "small");
    placeAt(game, 0, "p2", [other]);
    game.play(rage.id);
    for (let guard = 0; guard < 10; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision?.kind === "chooseObjects") game.decide([moved]);
      else if (decision?.kind === "chooseLocation") game.decide(decision.options[0] as string);
      else if (decision === null && game.state.players.p2.base.includes(moved)) game.passBoth();
      else break;
    }
    // The spell has resolved: the unit moved and the reflexive item waits on the Chain.
    expect(game.state.battlefields[0]!.units).toContain(moved);
    expect(game.state.cards[other]!.damage).toBe(0);
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.chain.priority).not.toBeNull();
    for (let guard = 0; guard < 10 && game.state.chain.items.length > 0; guard += 1) {
      if (game.state.pendingDecision !== null) game.decide([other]);
      else game.passBoth();
    }
    expect(game.state.cards[moved]?.damage ?? 0).toBe(2);
  });
});
