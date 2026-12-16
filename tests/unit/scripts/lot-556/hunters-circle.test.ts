import { describe, expect, it } from "vitest";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
  unitDef,
} from "../lot-351/helpers";

const circle = free("Hunters' Circle");
const sergeant = free("Vanguard Sergeant");
const grunt = unitDef("circle-grunt", 2, { energyCost: 2 });
const defs = defsOf(circle, sergeant, grunt);

describe("Hunters' Circle: the first unit or gear each player plays here on their turn costs [1] less.", () => {
  it("discounts only the first unit played here this turn", () => {
    const game = makeGame({ p1: { base: [sergeant.id], hand: [grunt.id, grunt.id] } }, defs);
    becomeField(game, 0, "Hunters' Circle", "p1");
    const [anchor] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [anchor!]);
    const here = { kind: "battlefield", id: game.state.battlefields[0]!.card } as const;

    setPool(game, 1);
    game.play(grunt.id, { location: here });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);

    setPool(game, 1);
    expect(rejectionOf(() => game.play(grunt.id, { location: here })).code).toBe("cannot_pay_cost");
    setPool(game, 2);
    game.play(grunt.id, { location: here });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("does not discount a unit played to the Base", () => {
    const game = makeGame({ p1: { hand: [grunt.id] } }, defs);
    becomeField(game, 0, "Hunters' Circle", "p1");
    setPool(game, 1);
    expect(rejectionOf(() => game.play(grunt.id)).code).toBe("cannot_pay_cost");
  });
});
