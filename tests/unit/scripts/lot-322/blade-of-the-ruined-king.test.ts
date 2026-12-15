import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const blade = free("Blade of the Ruined King");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(blade, sergeant, poro);

function staged(withUnits: readonly string[] = [sergeant.id, poro.id]) {
  const game = makeGame({ p1: { hand: [blade.id], base: [...withUnits] } }, defs);
  game.play(blade.id);
  resolveAll(game);
  const [gear] = namedIn(game, "p1", "base", blade.id);
  return { game, gear: gear! };
}

describe("Blade of the Ruined King: [Equip] — [order], Kill a friendly unit.", () => {
  it("is registered with Equip paid by Order power and killing a friendly unit", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blade of the Ruined King")).toBe(true);
    expect(CARD_SCRIPTS["Blade of the Ruined King"]!.keywords).toContainEqual({
      id: "equip",
      value: {
        power: ["order"],
        kill: { filter: { type: "unit", controller: "friendly" } },
      },
    });
  });

  it("kills the chosen friendly unit and attaches to the chosen friendly unit for Order power", () => {
    const { game, gear } = staged();
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [victim] = namedIn(game, "p1", "base", poro.id);
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear,
      abilityId: "kw:equip:0",
    });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([victim!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([unit!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toEqual([unit]);
    expect(game.state.cards[gear]!.attachedTo).toBe(unit);
    expect(game.state.cards[unit!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
  });

  it("rejects without Order power and without a friendly unit to kill", () => {
    const noPower = staged();
    expect(
      rejectionOf(() =>
        noPower.game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: noPower.gear,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    const noUnit = staged([]);
    noUnit.game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    expect(
      rejectionOf(() =>
        noUnit.game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: noUnit.gear,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
