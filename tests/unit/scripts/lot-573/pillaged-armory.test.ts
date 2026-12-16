import { describe, expect, it } from "vitest";
import {
  conquerWith,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  unitDef,
} from "./helpers";
import { mightOf } from "../lot-336/helpers";

const armory = free("Pillaged Armory");
const ally = unitDef("armory-ally", 2);
const defs = defsOf(armory, ally);

describe("Pillaged Armory: When you play this or when you conquer here, [Buff] a friendly unit.", () => {
  it("buffs the chosen friendly unit when played to a battlefield", () => {
    const game = makeGame({ p1: { hand: [armory.id], base: [ally.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ally.id);
    placeAt(game, 0, "p1", [unit!]);
    const before = mightOf(game, unit!);
    game.play(armory.id, {
      location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    driveWith(game, () => [unit!]);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(before + 1);
  });
});
