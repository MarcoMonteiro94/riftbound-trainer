/** #1405: Tianna Crownguard, "opponents can't gain points": from any source, not only Scoring. */

import { describe, expect, it } from "vitest";
import {
  becomeField,
  conquerWith,
  def,
  defsOf,
  drive,
  free,
  handToTrash,
  makeGame,
  only,
  placeAt,
  probe,
} from "./helpers";

const tianna = free("Tianna Crownguard");
const poro = free("Daring Poro");
const gust = def("Gust");
const deck = Array<string>(8).fill(gust.id);
const gain = probe("Point Probe", {
  kind: "gainPoint",
  player: "opponent",
  amount: 1,
});

const probeDraw = probe("Draw Probe", { kind: "draw", amount: 1 });

/** p1 plays; p2's Tianna sits on the second battlefield, at p2's base when `away`. */
function game(away = false) {
  const g = makeGame(
    {
      p1: { hand: [gain.def.id], base: [poro.id], mainDeck: deck },
      p2: { base: [tianna.id], mainDeck: deck },
    },
    defsOf(tianna, poro, gust, gain.def, def("Targon's Peak")),
    [gain.script],
  );
  if (!away) placeAt(g, 1, "p2", [only(g, "p2", "base", tianna.id)]);
  return g;
}

describe("Tianna Crownguard", () => {
  it("lets the opponent Conquer, but gives no point", () => {
    const g = game();
    conquerWith(g, [only(g, "p1", "base", poro.id)]);
    drive(g);
    expect(g.state.players.p1.points).toBe(0);
    expect(g.state.scoredThisTurn.p1).toHaveLength(1);
    expect(g.state.conqueredThisTurn.p1).toHaveLength(1);
  });

  it("still triggers the battlefield's conquer ability", () => {
    const g = game();
    becomeField(g, 0, "Targon's Peak");
    conquerWith(g, [only(g, "p1", "base", poro.id)]);
    drive(g);
    expect(g.state.delayed.length).toBeGreaterThan(0);
  });

  it("stops points given by an effect", () => {
    // p2 casts "your opponent gains a point" on itself: p1's Tianna.
    const g = makeGame(
      {
        p1: { hand: [gain.def.id], base: [tianna.id], mainDeck: deck },
        p2: { mainDeck: deck },
      },
      defsOf(tianna, gust, gain.def),
      [gain.script],
    );
    placeAt(g, 0, "p1", [only(g, "p1", "base", tianna.id)]);
    g.play(gain.def.id);
    drive(g);
    expect(g.state.players.p2.points).toBe(0);
  });

  it("does nothing while she is in a Base", () => {
    const g = game(true);
    conquerWith(g, [only(g, "p1", "base", poro.id)]);
    drive(g);
    expect(g.state.players.p1.points).toBe(1);
  });

  it("stops the Burn Out point", () => {
    // p1 burns out, which would give p2 a point, with p1's Tianna in play.
    const g = makeGame(
      {
        p1: { hand: [probeDraw.def.id, gust.id], base: [tianna.id], mainDeck: [] },
        p2: { mainDeck: deck },
      },
      defsOf(tianna, gust, probeDraw.def),
      [probeDraw.script],
    );
    handToTrash(g, only(g, "p1", "hand", gust.id), "p1");
    placeAt(g, 0, "p1", [only(g, "p1", "base", tianna.id)]);
    g.play(probeDraw.def.id);
    drive(g);
    expect(g.state.players.p1.hand).toHaveLength(1);
    expect(g.state.players.p2.points).toBe(0);
  });
});
