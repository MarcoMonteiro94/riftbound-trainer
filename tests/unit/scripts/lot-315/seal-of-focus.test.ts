import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, opponentsTurn, rejectionOf } from "./helpers";

const seal = def("Seal of Focus");
const defs = defsOf(seal);

describe("Seal of Focus: :rb_exhaust:: [Reaction] — [Add] :rb_rune_calm:.", () => {
  it("is registered with the activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Seal of Focus")).toBe(true);
    expect(CARD_SCRIPTS["Seal of Focus"]!.abilities).toHaveLength(1);
  });

  it("adds 1 Calm Power and exhausts itself", () => {
    const game = makeGame({ p1: { base: [seal.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", seal.id);
    game.apply({ type: "activateAbility", seat: "p1", sourceId: gear!, abilityId: "addCalm" });
    expect(game.state.runePools.p1.power.calm).toBe(1);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(
      rejectionOf(() =>
        game.apply({ type: "activateAbility", seat: "p1", sourceId: gear!, abilityId: "addCalm" }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("is a [Reaction]: works on the opponent's turn", () => {
    const game = makeGame({ p1: { base: [seal.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", seal.id);
    opponentsTurn(game);
    game.apply({ type: "activateAbility", seat: "p1", sourceId: gear!, abilityId: "addCalm" });
    expect(game.state.runePools.p1.power.calm).toBe(1);
  });
});
