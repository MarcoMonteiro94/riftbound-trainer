import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const atlas = free("World Atlas");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(atlas, sergeant);

describe("World Atlas: [Equip] :rb_rune_mind:.", () => {
  it("is registered with Equip paid with one Mind power", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "World Atlas")).toBe(true);
    expect(CARD_SCRIPTS["World Atlas"]!.keywords).toContainEqual({
      id: "equip",
      value: { power: ["mind"] },
    });
  });

  it("attaches to a friendly unit for one Mind power", () => {
    const game = makeGame({ p1: { hand: [atlas.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(atlas.id);
    const [gear] = namedIn(game, "p1", "base", atlas.id);
    game.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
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
    expect(game.state.cards[unit!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.mind).toBe(0);
  });

  it("rejects the Equip without Mind power and without a friendly unit", () => {
    const noPower = makeGame({ p1: { hand: [atlas.id], base: [sergeant.id] } }, defs);
    noPower.play(atlas.id);
    const [gear] = namedIn(noPower, "p1", "base", atlas.id);
    expect(
      rejectionOf(() =>
        noPower.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    const noUnit = makeGame({ p1: { hand: [atlas.id] } }, defs);
    noUnit.play(atlas.id);
    const [lonely] = namedIn(noUnit, "p1", "base", atlas.id);
    noUnit.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
    });
    expect(
      rejectionOf(() =>
        noUnit.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: lonely!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});
