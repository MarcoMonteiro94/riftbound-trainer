import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const dirk = free("Serrated Dirk");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(dirk, sergeant);

function staged(withUnit = true) {
  const game = makeGame({ p1: { hand: [dirk.id], base: withUnit ? [sergeant.id] : [] } }, defs);
  game.play(dirk.id);
  const [gear] = namedIn(game, "p1", "base", dirk.id);
  return { game, gear: gear! };
}

describe("Serrated Dirk: [Equip] :rb_rune_fury:.", () => {
  it("is registered with Equip paid with one Fury power", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Serrated Dirk")).toBe(true);
    expect(CARD_SCRIPTS["Serrated Dirk"]!.keywords).toContainEqual({
      id: "equip",
      value: { power: ["fury"] },
    });
  });

  it("attaches to a friendly unit for one Fury power", () => {
    const { game, gear } = staged();
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear,
      abilityId: "kw:equip:0",
    });
    if (game.state.pendingDecision !== null) game.decide([unit!]);
    resolveAll(game);
    expect(game.state.cards[gear]!.attachedTo).toBe(unit);
    expect(game.state.cards[unit!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });

  it("rejects without Fury power and without a friendly unit", () => {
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

    const noUnit = staged(false);
    noUnit.game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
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
    ).toBe("no_legal_targets");
  });
});
