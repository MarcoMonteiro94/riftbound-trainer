import { describe, expect, it } from "vitest";
import { assertConservation } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const patron = free("Cruel Patron");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(patron, sergeant);

describe("Cruel Patron: As an additional cost to play me, kill a friendly unit.", () => {
  it("is registered with the mandatory kill cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Cruel Patron")).toBe(true);
    expect(CARD_SCRIPTS["Cruel Patron"]!.additionalCosts).toEqual([
      { id: "kill", cost: { kill: { filter: { type: "unit", controller: "friendly" } } } },
    ]);
  });

  it("kills a friendly unit as a cost and enters the board", () => {
    const game = makeGame({ p1: { hand: [patron.id], base: [sergeant.id] } }, defs);
    const [victim] = namedIn(game, "p1", "base", sergeant.id);
    game.play(patron.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
    expect(game.state.cards[victim!]).toBeUndefined();
    expect(namedIn(game, "p1", "base", patron.id)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("cannot be played without a friendly unit, and does not kill an enemy one", () => {
    const noFriendly = makeGame({ p1: { hand: [patron.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => noFriendly.play(patron.id)).code).toBe("cannot_pay_cost");
    expect(namedIn(noFriendly, "p2", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(noFriendly, "p1", "hand", patron.id)).toHaveLength(1);
  });
});
