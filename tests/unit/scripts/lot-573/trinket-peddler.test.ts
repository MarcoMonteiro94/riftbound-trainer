import { describe, expect, it } from "vitest";
import {
  attack,
  defsOf,
  driveAuto,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  unitDef,
} from "./helpers";
import { mightOf } from "../lot-336/helpers";

const peddler = free("Trinket Peddler");
const foe = unitDef("peddler-foe", 5);
const defs = defsOf(peddler, foe);

describe("Trinket Peddler: [Disarm] (When I attack, give an enemy unit here -1 [Might] this turn.)", () => {
  it("gives the defending enemy unit -1 Might when attacking", () => {
    const game = makeGame({ p1: { base: [peddler.id] }, p2: { base: [foe.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", peddler.id);
    const [enemy] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p2", [enemy!]);
    attack(game, [id!]);
    driveAuto(game);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(4);
  });
});
