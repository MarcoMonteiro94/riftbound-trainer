import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const monkey = free("Sea Monkey");
const defs = defsOf(monkey);

describe("Sea Monkey: You may pay [1] as an additional cost to play me. When you play me, if you paid the additional cost, buff me.", () => {
  it("is registered with the optional Energy cost and the paid buff trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sea Monkey")).toBe(true);
    expect(CARD_SCRIPTS["Sea Monkey"]!.additionalCosts).toEqual([
      { id: "energy", optional: true, cost: { energy: 1 } },
    ]);
    expect(CARD_SCRIPTS["Sea Monkey"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "energy" },
      },
      effect: { kind: "buff", target: "self" },
    });
  });

  it("gets a buff only when the additional Energy is paid", () => {
    const paid = makeGame({ p1: { hand: [monkey.id] } }, defs);
    paid.edit((draft) => void (draft.runePools.p1.energy = 1));
    paid.play(monkey.id);
    expect(paid.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    paid.decide(true);
    resolveAll(paid);
    const [unit] = namedIn(paid, "p1", "base", monkey.id);
    expect(paid.state.cards[unit!]!.counters).toEqual({ buff: 1 });
    expect(paid.state.runePools.p1.energy).toBe(0);

    const declined = makeGame({ p1: { hand: [monkey.id] } }, defs);
    declined.edit((draft) => void (draft.runePools.p1.energy = 1));
    declined.play(monkey.id);
    declined.decide(false);
    resolveAll(declined);
    const [plain] = namedIn(declined, "p1", "base", monkey.id);
    expect(declined.state.cards[plain!]!.counters).toBeUndefined();
    expect(declined.state.runePools.p1.energy).toBe(1);
  });

  it("does not offer the cost without the Energy", () => {
    const game = makeGame({ p1: { hand: [monkey.id] } }, defs);
    game.play(monkey.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", monkey.id);
    expect(game.state.cards[unit!]!.counters).toBeUndefined();
  });
});
