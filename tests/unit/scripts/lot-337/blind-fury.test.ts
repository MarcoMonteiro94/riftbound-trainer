import { describe, expect, it } from "vitest";
import { def, defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const blindFury = free("Blind Fury");
const kadregrin = def("Kadregrin the Infernal");
const poro = free("Daring Poro");
const defs = defsOf(blindFury, kadregrin, poro);

describe("Blind Fury: reveal opponents' top card, banish and play one ignoring its cost", () => {
  it("plays the opponent's top card ignoring its cost under your control", () => {
    const game = makeGame(
      {
        p1: { hand: [blindFury.id] },
        p2: { mainDeck: [kadregrin.id, poro.id, poro.id] },
      },
      defs,
    );
    game.play(blindFury.id);
    resolveAll(game);
    const played = game.state.players.p1.base.find(
      (id) => game.state.cards[id]?.defId === kadregrin.id,
    );
    expect(played).toBeDefined();
    expect(game.state.cards[played!]!.controller).toBe("p1");
    expect(game.state.cards[played!]!.owner).toBe("p2");
    expect(namedIn(game, "p2", "banishment", kadregrin.id)).toHaveLength(0);
    expect(game.state.players.p2.mainDeck).toHaveLength(2);
  });

  it("does nothing harmful when the opponent has no card to reveal", () => {
    const game = makeGame({ p1: { hand: [blindFury.id] }, p2: {} }, defs);
    game.play(blindFury.id);
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", blindFury.id)).toHaveLength(0);
  });
});

describe("Blind Fury: replay determinism", () => {
  it("settles with no decisions for a single opponent", () => {
    const game = makeGame(
      { p1: { hand: [blindFury.id] }, p2: { mainDeck: [poro.id, poro.id] } },
      defs,
    );
    game.play(blindFury.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
  });
});
