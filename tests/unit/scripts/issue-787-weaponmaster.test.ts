import { describe, expect, it } from "vitest";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  rune,
  setPool,
  settle,
} from "./lot-349/helpers";

const azir = free("Azir - Emperor of the Sands");
const longSword = free("Long Sword");
const doransShield = free("Doran's Shield");
const defs = defsOf(azir, longSword, doransShield, rune);

/**
 * #787: Azir plays a Sand Soldier with Weaponmaster. After Azir's ability paid its
 * 1 Energy there is no pool and no ready rune left to pay an Equip cost.
 */
function azirTurn(runeCount: number, gears = [longSword]) {
  const game = makeGame(
    {
      p1: {
        legend: azir.id,
        hand: gears.map((gear) => gear.id),
        runes: Array<string>(runeCount).fill(rune.id),
      },
      p2: {},
    },
    defs,
  );
  const [azirId] = namedIn(game, "p1", "legendZone", azir.id);
  for (const gear of gears) game.play(gear.id);
  resolveAll(game);
  const gearIds = gears.flatMap((gear) => namedIn(game, "p1", "base", gear.id));
  // Azir's activation costs 1 Energy: the pool is empty afterwards.
  setPool(game, 1);
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: azirId!,
    abilityId: "playSandSoldierAfterEquipment",
  });
  settle(game);
  return { game, gearIds };
}

describe("Weaponmaster with nothing payable (#787)", () => {
  it("does not offer the prompt when no Equip cost can be paid", () => {
    const { game, gearIds } = azirTurn(0);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.cards[gearIds[0]!]!.attachedTo).toBeUndefined();
  });

  it("offers only Equipment whose Equip cost can be paid", () => {
    const { game, gearIds } = azirTurn(1, [longSword, doransShield]);
    const decision = game.state.pendingDecision;
    expect(decision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = decision?.kind === "chooseObjects" ? decision.options : [];
    expect(options).toContain(gearIds[0]);
    expect(options).not.toContain(gearIds[1]);
    expect(options).toHaveLength(1);
    game.decide([gearIds[0]!]);
    resolveAll(game);
    const [soldier] = namedIn(game, "p1", "base", "token:Sand Soldier");
    expect(game.state.cards[gearIds[0]!]!.attachedTo).toBe(soldier);
    expect(game.state.cards[gearIds[1]!]!.attachedTo).toBeUndefined();
  });
});
