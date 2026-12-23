/** #1405: Highlander, "the next time it would die this turn, heal it, exhaust it, and recall it". */

import { describe, expect, it } from "vitest";
import { def, defsOf, drive, free, makeGame, only, placeAt, probe } from "./helpers";

describe("Highlander", () => {
  it("heals the unit it recalls", () => {
    const highlander = free("Highlander");
    const ally = { ...free("Daring Poro"), id: "ally", name: "Ally", might: 4 };
    const gust = def("Gust");
    const deck = Array<string>(8).fill(gust.id);
    const hit = probe("Damage Probe", {
      kind: "deal",
      target: { type: "unit", controller: "friendly" },
      amount: 4,
    });
    const game = makeGame(
      {
        p1: { hand: [highlander.id, hit.def.id], base: ["ally"], mainDeck: deck },
        p2: { mainDeck: deck },
      },
      defsOf(highlander, ally, gust, hit.def),
      [hit.script],
    );
    const id = only(game, "p1", "base", "ally");
    placeAt(game, 0, "p1", [id]);
    game.play(highlander.id);
    drive(game, { pick: () => [id] });
    game.play(hit.def.id);
    drive(game);
    expect(game.state.players.p1.base).toContain(id);
    expect(game.state.cards[id]!.damage).toBe(0);
    expect(game.state.cards[id]!.exhausted).toBe(true);
  });
});
