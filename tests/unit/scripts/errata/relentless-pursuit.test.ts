/** #1405: Relentless Pursuit attaches "up to one Equipment", chosen as it is played. */

import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, optionsOf, settle } from "./helpers";

const pursuit = free("Relentless Pursuit");
const poro = free("Daring Poro");
const sword = free("Long Sword");

const setup = () =>
  makeGame(
    { p1: { hand: [pursuit.id], base: [poro.id, sword.id] }, p2: {} },
    defsOf(pursuit, poro, sword),
  );

/** Answers the choices made as the spell is played: unit and Equipment. */
function choose(game: ReturnType<typeof setup>, gear: string, attach: boolean) {
  while (game.state.pendingDecision !== null) {
    const options = optionsOf(game);
    if (options.includes(gear as never)) game.decide(attach ? [gear] : []);
    else game.decide([options[0]!]);
  }
}

/** Resolves; only the Move's destination is still to be chosen. */
function resolve(game: ReturnType<typeof setup>) {
  settle(game);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseLocation" });
  game.decide(game.state.battlefields[0]!.card);
  settle(game);
  expect(game.state.pendingDecision).toBeNull();
}

describe("Relentless Pursuit", () => {
  it("chooses the Equipment as it is played", () => {
    const game = setup();
    const [unit] = namedIn(game, "p1", "base", poro.id);
    const [gear] = namedIn(game, "p1", "base", sword.id);
    game.play(pursuit.id);
    choose(game, gear!, true);
    resolve(game);
    expect(game.state.cards[gear!]?.attachedTo).toBe(unit);
  });

  it("may attach none", () => {
    const game = setup();
    const [gear] = namedIn(game, "p1", "base", sword.id);
    game.play(pursuit.id);
    choose(game, gear!, false);
    resolve(game);
    expect(game.state.cards[gear!]?.attachedTo).toBeUndefined();
  });
});
