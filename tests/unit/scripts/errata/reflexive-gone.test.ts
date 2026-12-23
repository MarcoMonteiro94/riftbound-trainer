/** #1405: the response window of the new Reflexive Triggers: the unit they need can be gone. */

import { describe, expect, it } from "vitest";
import { def, defsOf, free, makeGame, namedIn, only, placeAt, probe, toTrash } from "./helpers";

const rage = free("Dragon's Rage");
const mirror = free("Mirror Image");
const keeper = free("Keeper of Masks");
const big = { ...free("Daring Poro"), id: "big", name: "Big", might: 3 };
const small = { ...free("Daring Poro"), id: "small", name: "Small", might: 2 };
const gust = def("Gust");
const deck = Array<string>(8).fill(gust.id);
const bystander = probe("Nothing", { kind: "draw", amount: 0 });

type Game = ReturnType<typeof makeGame>;

/** Answers every choice with its first option and passes until the Chain is empty. */
function finish(game: Game) {
  for (let guard = 0; guard < 30; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) game.decide([(decision.options as string[])[0]!]);
    else if (game.state.chain.items.length > 0) game.passBoth();
    else return;
  }
  throw new Error("The chain did not settle");
}

describe("Reflexive Triggers whose unit left in the response window", () => {
  it("Dragon's Rage: the moved unit is gone", () => {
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
    if (game.state.pendingDecision !== null) game.decide([other]);
    toTrash(game, moved, "p2");
    finish(game);
    expect(game.state.cards[other]!.damage).toBe(0);
  });

  it("Mirror Image: the copied unit is gone, the Reflection stays plain", () => {
    const game = makeGame({ p1: { hand: [mirror.id], base: [small.id] } }, defsOf(mirror, small));
    const [source] = namedIn(game, "p1", "base", small.id);
    game.play(mirror.id);
    game.passBoth();
    toTrash(game, source!, "p1");
    finish(game);
    expect(game.state.players.p1.base).toHaveLength(1);
  });

  it("Keeper of Masks: the Keeper is gone, the Reflections stay plain", () => {
    const game = makeGame(
      { p1: { hand: [keeper.id, bystander.def.id] } },
      defsOf(keeper, bystander.def),
      [bystander.script],
    );
    game.play(keeper.id);
    game.passBoth();
    const [source] = namedIn(game, "p1", "base", keeper.id);
    toTrash(game, source!, "p1");
    finish(game);
    expect(game.state.players.p1.base).toHaveLength(2);
  });
});
