/** #1405: Janna - Savior moves "up to one enemy unit". */

import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle, optionsOf } from "./helpers";

const janna = free("Janna - Savior");
const poro = free("Daring Poro");

describe("Janna - Savior", () => {
  it("may move no enemy unit", () => {
    const game = makeGame(
      { p1: { hand: [janna.id], base: [poro.id] }, p2: { base: [poro.id] } },
      defsOf(janna, poro),
    );
    placeAt(game, 0, "p1", namedIn(game, "p1", "base", poro.id));
    const enemy = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", enemy);
    game.play(janna.id, {
      location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).toEqual(enemy);
    game.decide([]);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(enemy[0]);
  });
});
