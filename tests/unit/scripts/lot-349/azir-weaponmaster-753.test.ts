import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, resolveAll, setPool, settle } from "./helpers";

const azir = free("Azir - Emperor of the Sands");
const equipment = free("Long Sword");
const defs = defsOf(azir, equipment);

describe("Azir - Emperor of the Sands (#753): Sand Soldiers played by Azir have Weaponmaster", () => {
  it("offers the Weaponmaster Equip choice when a Sand Soldier token is played", () => {
    const game = makeGame({ p1: { legend: azir.id, hand: [equipment.id] }, p2: {} }, defs);
    const [azirId] = namedIn(game, "p1", "legendZone", azir.id);
    game.play(equipment.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", equipment.id);
    setPool(game, 1);
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: azirId!,
      abilityId: "playSandSoldierAfterEquipment",
    });
    settle(game);
    // Weaponmaster ("when you play me, you may pay Equip to attach") must ask.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([gear!]);
    resolveAll(game);
    const [soldier] = namedIn(game, "p1", "base", "token:Sand Soldier");
    expect(game.state.cards[gear!]!.attachedTo).toBe(soldier);
  });

  it("may decline: the Equipment stays put and nothing is paid", () => {
    const game = makeGame({ p1: { legend: azir.id, hand: [equipment.id] }, p2: {} }, defs);
    const [azirId] = namedIn(game, "p1", "legendZone", azir.id);
    game.play(equipment.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", equipment.id);
    setPool(game, 1);
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: azirId!,
      abilityId: "playSandSoldierAfterEquipment",
    });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBeUndefined();
    expect(game.state.runePools.p1.power.fury).toBe(1);
  });
});
