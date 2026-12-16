import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { becomeField, defsOf, free, makeGame, namedIn, placeAt, unitDef } from "../lot-351/helpers";

const champ = unitDef("pa-champion", 3, { supertype: "champion" });
const plain = unitDef("pa-plain", 3);
const amphitheater = free("Packed Amphitheater");
const defs = defsOf(amphitheater, champ, plain);

describe("Packed Amphitheater: champion units here have +1 Might.", () => {
  it("buffs a champion here but not a non-champion or one at base", () => {
    const game = makeGame({ p1: { base: [champ.id, champ.id, plain.id] } }, defs);
    becomeField(game, 0, "Packed Amphitheater", "p1");
    const [here, away] = namedIn(game, "p1", "base", champ.id);
    const [other] = namedIn(game, "p1", "base", plain.id);
    placeAt(game, 0, "p1", [here!, other!]);
    const might = (id: typeof here) =>
      getMight(game.state, game.defs, id!, DEFAULT_RULES.effectProviders);
    expect(might(here)).toBe(4);
    expect(might(other)).toBe(3);
    expect(might(away)).toBe(3);
  });
});
