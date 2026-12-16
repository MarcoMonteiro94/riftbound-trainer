import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, setPool } from "./helpers";

const henge = free("Ancient Henge");
const defs = defsOf(henge);

describe("Ancient Henge: [Exhaust]: [Reaction] — Pay any amount of Energy to Add that much rainbow Power", () => {
  it("asks for the amount from 0 to the pool's Energy and Adds that much universal Power", () => {
    const game = makeGame({ p1: { base: [henge.id] } }, defs);
    const [hengeId] = namedIn(game, "p1", "base", henge.id);
    setPool(game, 3);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: hengeId!,
      abilityId: "payAnyEnergyForRainbow",
    });
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseNumber",
      options: [0, 1, 2, 3],
    });
    game.decide(2);
    expect(game.state.runePools.p1).toMatchObject({ energy: 1, universal: 2 });
    expect(game.state.cards[hengeId!]!.exhausted).toBe(true);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("with an empty pool pays 0 and Adds nothing, without asking", () => {
    const game = makeGame({ p1: { base: [henge.id] } }, defs);
    const [hengeId] = namedIn(game, "p1", "base", henge.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: hengeId!,
      abilityId: "payAnyEnergyForRainbow",
    });
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, universal: 0 });
    expect(game.state.cards[hengeId!]!.exhausted).toBe(true);
  });
});
