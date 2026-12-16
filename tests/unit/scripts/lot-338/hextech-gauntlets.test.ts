import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, driveWith, free, makeGame, namedIn, setPool } from "./helpers";

const gauntlets = free("Hextech Gauntlets");
const poro = def("Daring Poro");
const sergeant = def("Vanguard Sergeant");
const defs = defsOf(gauntlets, poro, sergeant);

function equip(targetId: string, energy: number, universal: number) {
  const game = makeGame({ p1: { base: [gauntlets.id, targetId] } }, defs);
  const [gear] = namedIn(game, "p1", "base", gauntlets.id);
  const [target] = namedIn(game, "p1", "base", targetId === poro.id ? poro.id : sergeant.id);
  setPool(game, energy, {}, "p1");
  game.edit((draft) => {
    draft.runePools.p1.universal = universal;
  });
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear!,
    abilityId: "kw:equip:0",
  });
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [target!];
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, gear: gear!, target: target! };
}

describe("Hextech Gauntlets: [Equip] [3][rainbow], Energy cost reduced by the chosen unit's Might", () => {
  it("is registered with the Equip cost and the might discount", () => {
    expect(CARD_SCRIPTS["Hextech Gauntlets"]!.keywords).toEqual([
      { id: "equip", value: { energy: 3, power: ["A"] } },
    ]);
  });

  it("reduces the equip Energy by a 2-Might unit's Might and still pays rainbow Power", () => {
    const { game, gear, target } = equip(poro.id, 1, 1);
    expect(game.state.cards[gear]!.attachedTo).toBe(target);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("never goes below 0 Energy with a 4-Might unit", () => {
    const { game, gear, target } = equip(sergeant.id, 0, 1);
    expect(game.state.cards[gear]!.attachedTo).toBe(target);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.universal).toBe(0);
  });
});
