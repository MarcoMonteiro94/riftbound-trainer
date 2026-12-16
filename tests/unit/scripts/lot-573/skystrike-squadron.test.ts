import { describe, expect, it } from "vitest";
import { def, defsOf, driveWith, free, makeGame, namedIn, setPool, unitDef } from "./helpers";
import { rejectionOf } from "../lot-317/helpers";

const squadron = def("Skystrike Squadron");
const gearCard = free("Pillaged Armory");
const defs = defsOf(squadron, gearCard);

function stage(energy: number) {
  const game = makeGame({ p1: { hand: [squadron.id], base: [gearCard.id] } }, defs);
  setPool(game, energy);
  return game;
}

describe("Skystrike Squadron: you may return a friendly gear to its owner's hand as an additional cost to play me. If you do, I cost [2] less.", () => {
  it("plays for 5 Energy less 2 when a gear is returned", () => {
    const game = stage(5);
    game.play(squadron.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    driveWith(game, (decision) =>
      decision.kind === "yesNo" ? true : [namedIn(game, "p1", "base", gearCard.id)[0]!],
    );
    expect(namedIn(game, "p1", "hand", gearCard.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", squadron.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(2);
  });

  it("is not playable at that price when declined", () => {
    const game = stage(3);
    game.play(squadron.id);
    expect(() => game.decide(false)).toThrow();
    expect(rejectionOf(() => game.decide(false)).code).toBeDefined();
  });
});
