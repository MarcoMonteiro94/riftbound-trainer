import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import {
  becomeField,
  conquerWith,
  def,
  defsOf,
  driveAuto,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
  unitDef,
} from "./helpers";

const scout = unitDef("hideout-scout", 2);
const recruit: CardDefinition = {
  ...unitDef("hideout-recruit", 2),
  domains: ["fury"],
};
const defs = defsOf(scout, recruit, def("Firelights' Hideout"));

function stage(conquer: boolean) {
  const game = makeGame({ p1: { hand: [recruit.id, recruit.id], base: [scout.id] } }, defs);
  becomeField(game, 0, "Firelights' Hideout", null);
  const [mover] = namedIn(game, "p1", "base", scout.id);
  setPool(game, 2, { fury: 2 });
  if (conquer) {
    conquerWith(game, [mover!]);
    driveAuto(game);
    resolveAll(game);
  }
  return game;
}

describe("Firelights' Hideout: when you conquer here, the next unit you play this turn has [Accelerate].", () => {
  it("offers Accelerate on the next unit after a conquer here", () => {
    const game = stage(true);
    game.play(recruit.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
  });

  it("only the next unit gets it", () => {
    const game = stage(true);
    game.play(recruit.id);
    game.decide(false);
    resolveAll(game);
    game.play(recruit.id);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("does not offer Accelerate without a conquer here", () => {
    const game = stage(false);
    game.play(recruit.id);
    expect(game.state.pendingDecision).toBeNull();
  });
});
