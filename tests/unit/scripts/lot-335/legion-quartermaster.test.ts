import { describe, expect, it } from "vitest";
import { assertConservation } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const quartermaster = free("Legion Quartermaster");
const gear = free("Jagged Cutlass");
const defs = defsOf(quartermaster, gear);

describe("Legion Quartermaster: As an additional cost to play me, return a friendly gear to its owner's hand.", () => {
  it("is registered with the mandatory friendly gear return cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Legion Quartermaster")).toBe(true);
    expect(CARD_SCRIPTS["Legion Quartermaster"]!.additionalCosts).toEqual([
      { id: "gear", cost: { returnToHand: { filter: { type: "gear", controller: "friendly" } } } },
    ]);
  });

  it("returns a friendly gear to hand as a cost and enters the board", () => {
    const game = makeGame({ p1: { hand: [quartermaster.id], base: [gear.id] } }, defs);
    game.play(quartermaster.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "base", quartermaster.id)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("cannot be played without a friendly gear, and does not offer an enemy one", () => {
    const none = makeGame({ p1: { hand: [quartermaster.id] } }, defs);
    expect(rejectionOf(() => none.play(quartermaster.id)).code).toBe("cannot_pay_cost");
    expect(namedIn(none, "p1", "hand", quartermaster.id)).toHaveLength(1);

    const enemyGear = makeGame({ p1: { hand: [quartermaster.id] }, p2: { base: [gear.id] } }, defs);
    expect(rejectionOf(() => enemyGear.play(quartermaster.id)).code).toBe("cannot_pay_cost");
    expect(namedIn(enemyGear, "p2", "base", gear.id)).toHaveLength(1);
  });
});
