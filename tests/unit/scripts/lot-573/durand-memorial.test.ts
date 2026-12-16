import { describe, expect, it } from "vitest";
import { hasKeyword } from "@/lib/sim/engine";
import {
  attack,
  becomeField,
  defsOf,
  driveAuto,
  free,
  makeGame,
  namedIn,
  placeAt,
} from "./helpers";

const memorial = free("Durand Memorial");
const attacker = free("Vanguard Sergeant");
const defender = free("Daring Poro");
const defs = defsOf(memorial, attacker, defender);

describe("Durand Memorial: When you defend here, choose a unit you control here. Give it [Tank] this combat.", () => {
  it("gives the defending unit Tank when it is attacked here", () => {
    const game = makeGame({ p1: { base: [attacker.id] }, p2: { base: [defender.id] } }, defs);
    becomeField(game, 0, "Durand Memorial", "p2");
    const [mine] = namedIn(game, "p1", "base", attacker.id);
    const [theirs] = namedIn(game, "p2", "base", defender.id);
    placeAt(game, 0, "p2", [theirs!]);
    attack(game, [mine!], 0);
    driveAuto(game);
    expect(hasKeyword(game.state, game.defs, theirs!, "tank")).toBe(true);
  });
});
