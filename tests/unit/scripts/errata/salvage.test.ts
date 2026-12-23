/** #1405: Salvage kills "up to one gear", chosen as it is played. */

import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, optionsOf, resolveAll } from "./helpers";

const salvage = free("Salvage");
const gear = free("Orb of Regret");
const poro = free("Daring Poro");

const setup = () =>
  makeGame(
    { p1: { hand: [salvage.id], base: [gear.id], mainDeck: [poro.id] }, p2: {} },
    defsOf(salvage, gear, poro),
  );

describe("Salvage", () => {
  it("chooses its gear as it is played, and may choose none", () => {
    const game = setup();
    game.play(salvage.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).toHaveLength(1);
    game.decide([]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
  });

  it("kills the chosen gear", () => {
    const game = setup();
    game.play(salvage.id);
    game.decide([...optionsOf(game)]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
  });
});
