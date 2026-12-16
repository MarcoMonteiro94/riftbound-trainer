import { describe, expect, it } from "vitest";
import { assertConservation } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const punk = free("Zaun Punk");
const gear = free("Jagged Cutlass");
const defs = defsOf(punk, gear);

describe("Zaun Punk: You may kill a friendly gear as an additional cost to play me. When you play me, if you paid the additional cost, kill a gear.", () => {
  it("is registered with the optional friendly gear cost and the paid kill trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Zaun Punk")).toBe(true);
    expect(CARD_SCRIPTS["Zaun Punk"]!.additionalCosts).toEqual([
      {
        id: "gear",
        optional: true,
        cost: { kill: { filter: { type: "gear", controller: "friendly" } } },
      },
    ]);
    expect(CARD_SCRIPTS["Zaun Punk"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "gear" },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
          { kind: "kill", target: { bound: "gear" } },
        ],
      },
    });
  });

  it("kills a friendly gear as a cost and then kills a chosen gear", () => {
    const game = makeGame(
      { p1: { hand: [punk.id], base: [gear.id] }, p2: { base: [gear.id] } },
      defs,
    );
    const [own] = namedIn(game, "p1", "base", gear.id);
    const [enemy] = namedIn(game, "p2", "base", gear.id);
    game.play(punk.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(1);
    expect(game.state.cards[own!]).toBeUndefined();
    expect(game.state.cards[enemy!]).toBeUndefined();
    expect(namedIn(game, "p1", "base", punk.id)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("does nothing when declined, and does not offer enemy gears as the cost", () => {
    const declined = makeGame(
      { p1: { hand: [punk.id], base: [gear.id] }, p2: { base: [gear.id] } },
      defs,
    );
    declined.play(punk.id);
    declined.decide(false);
    resolveAll(declined);
    expect(namedIn(declined, "p1", "base", gear.id)).toHaveLength(1);
    expect(namedIn(declined, "p2", "base", gear.id)).toHaveLength(1);

    const enemyOnly = makeGame({ p1: { hand: [punk.id] }, p2: { base: [gear.id] } }, defs);
    enemyOnly.play(punk.id);
    expect(enemyOnly.state.pendingDecision).toBeNull();
    resolveAll(enemyOnly);
    expect(namedIn(enemyOnly, "p2", "base", gear.id)).toHaveLength(1);
    expect(namedIn(enemyOnly, "p1", "base", punk.id)).toHaveLength(1);
  });

  it("resolves cleanly when no gear is left for the trigger", () => {
    const game = makeGame({ p1: { hand: [punk.id], base: [gear.id] } }, defs);
    game.play(punk.id);
    game.decide(true);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", punk.id)).toHaveLength(1);
    expect(game.state.pendingDecision).toBeNull();
    assertConservation(game.state);
  });
});
