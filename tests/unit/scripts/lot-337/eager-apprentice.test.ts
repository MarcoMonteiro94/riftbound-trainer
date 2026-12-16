import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { defsOf, free, makeGame, namedIn, placeAt, setPool, resolveAll } from "./helpers";

const apprentice = free("Eager Apprentice");
const spell = (id: string, energyCost: number): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: ["mind"],
  energyCost,
  powerCost: [],
  tags: [],
  effect: { kind: "draw", amount: 0 },
});
const cheap = spell("spell-cheap", 1);
const two = spell("spell-two", 2);
const five = spell("spell-five", 5);
const defs = defsOf(apprentice, cheap, two, five);

describe("Eager Apprentice: spells you play cost 1 Energy less, to a minimum of 1, while at a battlefield", () => {
  it("reduces spell Energy costs at a battlefield down to 1", () => {
    const game = makeGame(
      { p1: { base: [apprentice.id], hand: [five.id, two.id, cheap.id] } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", apprentice.id);
    placeAt(game, 0, "p1", [unit!]);
    setPool(game, 10);
    game.play(five.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(6);
    game.play(two.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(5);
    game.play(cheap.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(4);
  });

  it("does not reduce spell costs while in the Base", () => {
    const game = makeGame({ p1: { base: [apprentice.id], hand: [two.id] } }, defs);
    setPool(game, 5);
    game.play(two.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(3);
  });
});
