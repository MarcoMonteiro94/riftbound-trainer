import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, optionsOf, resolveAll, settle } from "./helpers";

const seer = free("Gemcraft Seer");
const sergeant = free("Vanguard Sergeant");
const rune = def("Mind Rune");
const defs = defsOf(seer, sergeant, rune);
const providers = DEFAULT_RULES.effectProviders;

describe("Gemcraft Seer: [Vision]. Other friendly units have [Vision].", () => {
  it("is registered with Vision and the passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Gemcraft Seer")).toBe(true);
    const game = makeGame({ p1: { base: [seer.id, sergeant.id] } }, defs);
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    expect(keywordsOf(game.state, game.defs, other!, providers).map(({ id }) => id)).toEqual([
      "vision",
    ]);
  });

  it("grants Vision to another friendly unit being played, so its Play Effect predicts", () => {
    const game = makeGame(
      {
        p1: { base: [seer.id], hand: [sergeant.id], mainDeck: [sergeant.id, rune.id] },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    const top = game.state.players.p1.mainDeck[0]!;
    game.play(sergeant.id);
    settle(game);
    expect(optionsOf(game)).toEqual([top]);
    game.decide([]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", seer.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck[0]).toBe(top);
  });

  it("does not grant Vision to enemy units and its own Vision triggers when played", () => {
    const game = makeGame(
      {
        p1: { hand: [seer.id], mainDeck: [sergeant.id, rune.id] },
        p2: { base: [sergeant.id], mainDeck: [sergeant.id] },
      },
      defs,
    );
    const enemy = namedIn(game, "p2", "base", sergeant.id)[0]!;
    const top = game.state.players.p1.mainDeck[0]!;
    game.play(seer.id);
    settle(game);
    // Its own printed Vision triggers when it is played.
    expect(optionsOf(game)).toEqual([top]);
    game.decide([]);
    resolveAll(game);
    expect(keywordsOf(game.state, game.defs, enemy, providers)).toEqual([]);
  });

  it("does not trigger Vision for a friendly unit played without a Vision source", () => {
    const game = makeGame(
      { p1: { hand: [sergeant.id], mainDeck: [rune.id] }, p2: { mainDeck: [sergeant.id] } },
      defs,
    );
    game.play(sergeant.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
  });
});
