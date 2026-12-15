import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const shears = free("Sacred Shears");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(shears, sergeant);

describe("Sacred Shears: [Equip] [order].", () => {
  it("is registered with Equip paid with one Order power", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sacred Shears")).toBe(true);
    expect(CARD_SCRIPTS["Sacred Shears"]!.keywords).toContainEqual({
      id: "equip",
      value: { power: ["order"] },
    });
  });

  it("attaches to a friendly unit for one Order power", () => {
    const game = makeGame({ p1: { hand: [shears.id], base: [sergeant.id] } }, defs);
    game.play(shears.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [gear] = namedIn(game, "p1", "base", shears.id);
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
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
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
  });

  it("rejects without Order power and without a friendly unit", () => {
    const noPower = makeGame({ p1: { hand: [shears.id], base: [sergeant.id] } }, defs);
    noPower.play(shears.id);
    resolveAll(noPower);
    const [gear] = namedIn(noPower, "p1", "base", shears.id);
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

    const noUnit = makeGame({ p1: { hand: [shears.id] } }, defs);
    noUnit.play(shears.id);
    resolveAll(noUnit);
    const [lonely] = namedIn(noUnit, "p1", "base", shears.id);
    noUnit.edit((draft) => {
      draft.runePools.p1.power.order = 1;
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
