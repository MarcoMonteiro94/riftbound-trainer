import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const ring = free("Doran's Ring");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(ring, sergeant);

describe("Doran's Ring: [Equip] :rb_rune_chaos:.", () => {
  it("is registered with Equip paid with one Chaos power", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Doran's Ring")).toBe(true);
    expect(CARD_SCRIPTS["Doran's Ring"]!.keywords).toContainEqual({
      id: "equip",
      value: { power: ["chaos"] },
    });
  });

  it("attaches to a friendly unit for one Chaos power", () => {
    const game = makeGame({ p1: { hand: [ring.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(ring.id);
    const [gear] = namedIn(game, "p1", "base", ring.id);
    game.edit((draft) => {
      draft.runePools.p1.power.chaos = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:equip:0",
    });
    if (game.state.pendingDecision !== null) game.decide([unit!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(unit);
    expect(game.state.runePools.p1.power.chaos).toBe(0);
  });

  it("rejects the Equip without Chaos power", () => {
    const game = makeGame({ p1: { hand: [ring.id], base: [sergeant.id] } }, defs);
    game.play(ring.id);
    const [gear] = namedIn(game, "p1", "base", ring.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
