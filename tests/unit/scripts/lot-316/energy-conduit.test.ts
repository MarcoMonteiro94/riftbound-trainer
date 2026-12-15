import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, opponentsTurn, rejectionOf } from "./helpers";

const conduit = def("Energy Conduit");
const defs = defsOf(conduit);

describe("Energy Conduit: :rb_exhaust:: [Reaction] — [Add] :rb_energy_1:.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Energy Conduit")).toBe(true);
  });

  it("exhausts to add 1 Energy and cannot be reused while exhausted", () => {
    const game = makeGame({ p1: { base: [conduit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", conduit.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "addEnergy",
    });
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "addEnergy",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("is a [Reaction] ability, usable on the opponent's turn", () => {
    const game = makeGame({ p1: { base: [conduit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", conduit.id);
    opponentsTurn(game);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "addEnergy",
    });
    expect(game.state.runePools.p1.energy).toBe(1);
  });
});
