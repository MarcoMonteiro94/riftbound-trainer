import { describe, expect, it } from "vitest";
import { assertConservation } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const brazen = def("Brazen Buccaneer");
const filler = free("Daring Poro");
const defs = defsOf(brazen, filler);

describe("Brazen Buccaneer: As you play me, you may discard 1 as an additional cost. If you do, reduce my cost by [2].", () => {
  it("is registered with the optional discard cost and discount", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Brazen Buccaneer")).toBe(true);
    expect(CARD_SCRIPTS["Brazen Buccaneer"]!.additionalCosts).toEqual([
      {
        id: "discard",
        optional: true,
        cost: { discard: { count: 1 } },
        paid: [{ discount: { amount: 2 } }],
      },
    ]);
  });

  it("discards 1 to reduce its cost by 2, and pays full cost when declined", () => {
    const paid = makeGame({ p1: { hand: [brazen.id, filler.id] } }, defs);
    paid.edit((draft) => void (draft.runePools.p1.energy = 4));
    paid.play(brazen.id);
    expect(paid.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    paid.decide(true);
    resolveAll(paid);
    expect(paid.state.runePools.p1.energy).toBe(0);
    expect(namedIn(paid, "p1", "trash", filler.id)).toHaveLength(1);
    expect(namedIn(paid, "p1", "base", brazen.id)).toHaveLength(1);
    assertConservation(paid.state);

    const declined = makeGame({ p1: { hand: [brazen.id, filler.id] } }, defs);
    declined.edit((draft) => void (draft.runePools.p1.energy = 6));
    declined.play(brazen.id);
    declined.decide(false);
    resolveAll(declined);
    expect(declined.state.runePools.p1.energy).toBe(0);
    expect(namedIn(declined, "p1", "hand", filler.id)).toHaveLength(1);
    assertConservation(declined.state);
  });

  it("does not offer discarding when no card is in hand", () => {
    const game = makeGame({ p1: { hand: [brazen.id] } }, defs);
    game.edit((draft) => void (draft.runePools.p1.energy = 6));
    game.play(brazen.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "base", brazen.id)).toHaveLength(1);
  });
});
