import { describe, expect, it } from "vitest";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settleWith,
  unitDef,
} from "../lot-351/helpers";

const realm = free("Realm of Death");
const ally = unitDef("rod-ally", 3);
const enemy = unitDef("rod-enemy", 4);
const defs = defsOf(realm, ally, enemy);

describe("Realm of Death: -2 Might to an enemy unit and +2 to a friendly one, then they deal damage equal to their Mights to each other.", () => {
  it("kills the weakened enemy and leaves the strengthened ally standing", () => {
    const game = makeGame(
      { p1: { base: [ally.id], hand: [realm.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    game.play(realm.id);
    settleWith(game, (options) => [options[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", enemy.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", ally.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", realm.id)).toHaveLength(1);
  });
});
