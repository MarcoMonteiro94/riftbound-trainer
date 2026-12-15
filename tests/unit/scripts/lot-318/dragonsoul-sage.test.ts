import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, opponentsTurn, rejectionOf } from "./helpers";

const sage = freeSage();
function freeSage() {
  return { ...def("Dragonsoul Sage"), energyCost: 0, powerCost: [] };
}
const defs = defsOf(sage);

describe("Dragonsoul Sage: [Reaction][>] [E]: [Add] [1].", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dragonsoul Sage")).toBe(true);
  });

  it("exhausts to add 1 Energy and cannot be reused while exhausted", () => {
    const game = makeGame({ p1: { base: [sage.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sage.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: unit!,
      abilityId: "addEnergy",
    });
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: unit!,
          abilityId: "addEnergy",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("is a [Reaction] ability, usable on the opponent's turn", () => {
    const game = makeGame({ p1: { base: [sage.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sage.id);
    opponentsTurn(game);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: unit!,
      abilityId: "addEnergy",
    });
    expect(game.state.runePools.p1.energy).toBe(1);
  });
});
