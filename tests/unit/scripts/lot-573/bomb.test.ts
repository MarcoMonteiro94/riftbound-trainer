import { describe, expect, it } from "vitest";
import {
  defsOf,
  free,
  killGearSpell,
  makeGame,
  namedIn,
  resolveAll,
  settleWith,
  unitDef,
} from "./helpers";

const bomb = free("Bomb");
const enemy = unitDef("bomb-enemy", 5);
const defs = defsOf(bomb, enemy, killGearSpell);

describe("Bomb: [Deathknell] Deal 2 to an enemy unit here and kill all other Bombs you control here.", () => {
  it("deals 2 to an enemy unit here and kills the other Bombs here", () => {
    const game = makeGame(
      { p1: { base: [bomb.id, bomb.id], hand: [killGearSpell.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    const [first, second] = namedIn(game, "p1", "base", bomb.id);
    const [foe] = namedIn(game, "p2", "base", enemy.id);
    game.edit((draft) => {
      draft.players.p1.base = [];
      draft.players.p2.base = [];
      draft.battlefields[0]!.gear = [first!, second!];
      draft.battlefields[0]!.units = [foe!];
    });
    game.play(killGearSpell.id);
    settleWith(game, (options) => [options[0]!]);
    settleWith(game, (options) => [options[0]!]);
    resolveAll(game);
    // Each Bomb has its own Deathknell: 2 from the killed one, 2 from the Bomb it kills.
    expect(game.state.cards[foe!]!.damage).toBe(4);
    expect(game.state.battlefields[0]!.gear).toHaveLength(0);
  });
});
