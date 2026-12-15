import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, rune } from "./helpers";

const card = free("Blighted Battleaxe");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit, rune);

function activate(game: ReturnType<typeof makeGame>, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId: "kw:equip:0",
  });
}

describe("Blighted Battleaxe: [Equip] :rb_energy_1::rb_rune_fury:", () => {
  it("is registered with the Equip cost and printed 4 Energy", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blighted Battleaxe")).toBe(true);
    expect(CARD_SCRIPTS["Blighted Battleaxe"]!.keywords).toEqual([
      { id: "equip", value: { energy: 1, power: ["fury"] } },
    ]);
    expect(def("Blighted Battleaxe").energyCost).toBe(4);
  });

  it("pays 1 Energy and Fury power to attach to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    activate(game, gear!);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });

  it("rejects without the Energy or Fury power, and has no target with no friendly unit", () => {
    const noEnergy = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(noEnergy, "p1", "base", card.id);
    noEnergy.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    expect(rejectionOf(() => activate(noEnergy, gear!)).code).toBe("cannot_pay_cost");

    const noUnit = makeGame({ p1: { base: [card.id] }, p2: { base: [unit.id] } }, defs);
    const [alone] = namedIn(noUnit, "p1", "base", card.id);
    noUnit.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    expect(rejectionOf(() => activate(noUnit, alone!)).code).toBe("no_legal_targets");
  });
});
