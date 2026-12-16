import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { defsOf, free, makeGame, namedIn, setPool } from "./helpers";

const herald = free("Herald of Scales");
const dragonCheap: CardDefinition = {
  id: "dragon-cheap",
  name: "Dragon Cheap",
  type: "unit",
  domains: ["fury"],
  energyCost: 2,
  powerCost: [],
  might: 2,
  tags: ["Dragon"],
};
const dragonExpensive: CardDefinition = {
  ...dragonCheap,
  id: "dragon-expensive",
  name: "Dragon Expensive",
  energyCost: 9,
};
const nonDragon: CardDefinition = {
  ...dragonCheap,
  id: "non-dragon",
  name: "Non Dragon",
  energyCost: 3,
  tags: [],
};
const defs = defsOf(herald, dragonCheap, dragonExpensive, nonDragon);

describe("Herald of Scales: your Dragons' Energy costs are reduced by 2, to a minimum of 1", () => {
  it("reduces a Dragon's Energy cost by 2, not below 1, and leaves other cards alone", () => {
    const game = makeGame(
      {
        p1: {
          base: [herald.id],
          hand: [dragonExpensive.id, dragonCheap.id, nonDragon.id],
        },
      },
      defs,
    );
    setPool(game, 10);
    game.play(dragonExpensive.id);
    expect(game.state.runePools.p1.energy).toBe(3);
    setPool(game, 3);
    game.play(dragonCheap.id);
    expect(game.state.runePools.p1.energy).toBe(2);
    setPool(game, 3);
    game.play(nonDragon.id);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "base", herald.id)).toHaveLength(1);
  });

  it("does not discount without Herald of Scales on the board", () => {
    const game = makeGame({ p1: { hand: [dragonCheap.id] } }, defs);
    setPool(game, 5);
    game.play(dragonCheap.id);
    expect(game.state.runePools.p1.energy).toBe(3);
  });

  it("does not discount the opponent's Dragons", () => {
    const game = makeGame({ p1: { base: [herald.id] }, p2: { hand: [dragonCheap.id] } }, defs);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    setPool(game, 5, {}, "p2");
    game.play(dragonCheap.id, { seat: "p2" });
    expect(game.state.runePools.p2.energy).toBe(3);
  });
});
