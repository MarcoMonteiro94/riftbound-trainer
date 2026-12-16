import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const keeper = free("Clockwork Keeper");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(keeper, poro, gust);

describe("Clockwork Keeper: As you play me, you may pay [calm] as an additional cost. If you do, draw 1.", () => {
  it("is registered with the optional [calm] cost and the paid draw trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Clockwork Keeper")).toBe(true);
    expect(CARD_SCRIPTS["Clockwork Keeper"]!.additionalCosts).toEqual([
      { id: "calm", optional: true, cost: { power: ["calm"] } },
    ]);
    expect(CARD_SCRIPTS["Clockwork Keeper"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "calm" },
      },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("draws 1 when the [calm] rune is paid", () => {
    const game = makeGame({ p1: { hand: [keeper.id], mainDeck: [gust.id] } }, defs);
    game.edit((draft) => void (draft.runePools.p1.power.calm = 1));
    game.play(keeper.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.runePools.p1.power.calm).toBe(0);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", keeper.id)).toHaveLength(1);
  });

  it("does not draw when the cost is declined or cannot be paid", () => {
    const declined = makeGame({ p1: { hand: [keeper.id], mainDeck: [gust.id] } }, defs);
    declined.edit((draft) => void (draft.runePools.p1.power.calm = 1));
    declined.play(keeper.id);
    declined.decide(false);
    resolveAll(declined);
    expect(declined.state.runePools.p1.power.calm).toBe(1);
    expect(namedIn(declined, "p1", "hand", gust.id)).toHaveLength(0);

    const noCalm = makeGame({ p1: { hand: [keeper.id], mainDeck: [gust.id] } }, defs);
    noCalm.play(keeper.id);
    expect(noCalm.state.pendingDecision).toBeNull();
    resolveAll(noCalm);
    expect(namedIn(noCalm, "p1", "hand", gust.id)).toHaveLength(0);
    expect(namedIn(noCalm, "p1", "base", keeper.id)).toHaveLength(1);
  });
});
