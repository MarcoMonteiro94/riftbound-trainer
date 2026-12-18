import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, resolveAll, rune, setPool, settle } from "./helpers";

const azir = free("Azir - Emperor of the Sands");
const equipment = free("Long Sword");
const defs = defsOf(azir, equipment, rune);

/** #777: no Power floating in the pool, only a ready rune: Weaponmaster must still attach. */
function azirTurn(runes: number) {
  const game = makeGame(
    {
      p1: { legend: azir.id, hand: [equipment.id], runes: Array<string>(runes).fill(rune.id) },
      p2: {},
    },
    defs,
  );
  const [azirId] = namedIn(game, "p1", "legendZone", azir.id);
  game.play(equipment.id);
  resolveAll(game);
  const [gear] = namedIn(game, "p1", "base", equipment.id);
  // Azir's activation costs 1 Energy: the pool is empty of Power afterwards.
  setPool(game, 1);
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: azirId!,
    abilityId: "playSandSoldierAfterEquipment",
  });
  settle(game);
  return { game, gear: gear! };
}

describe("Azir Weaponmaster pays the Equip cost from ready runes (#777)", () => {
  it("attaches the Equipment to the Sand Soldier with an empty Power pool and a ready rune", () => {
    const { game, gear } = azirTurn(2);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([gear]);
    resolveAll(game);
    const [soldier] = namedIn(game, "p1", "base", "token:Sand Soldier");
    expect(game.state.cards[gear]!.attachedTo).toBe(soldier);
    expect(game.state.cards[soldier!]!.attachments).toContain(gear);
  });

  it("leaves the Equipment alone when no pool and no rune can pay", () => {
    const { game, gear } = azirTurn(0);
    if (game.state.pendingDecision !== undefined) game.decide([gear]);
    resolveAll(game);
    expect(game.state.cards[gear]!.attachedTo).toBeUndefined();
  });
});
