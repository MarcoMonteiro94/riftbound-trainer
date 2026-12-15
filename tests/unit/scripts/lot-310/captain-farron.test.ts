import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, baseOf, defsOf, free, makeGame, toBattlefield } from "./helpers";

const farron = free("Captain Farron");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(farron, sergeant);
const providers = DEFAULT_RULES.effectProviders;

describe("Captain Farron: Other friendly units here have [Assault].", () => {
  it("is registered with the passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Captain Farron")).toBe(true);
  });

  it("gives Assault (+1 Might while attacking) to another friendly unit at its battlefield only", () => {
    const game = makeGame(
      {
        p1: { base: [farron.id, sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [captain, companion, elsewhere] = baseOf(game, "p1");
    const [defenderA, defenderB] = baseOf(game, "p2");
    const field = game.state.battlefields[0]!.card;
    toBattlefield(game, defenderA!, 0);
    toBattlefield(game, defenderB!, 0);
    void field;
    attack(game, [captain!, companion!]);
    expect(getMight(game.state, game.defs, companion!, providers)).toBe(5);
    // Never itself, and never a friendly unit away from it.
    expect(getMight(game.state, game.defs, captain!, providers)).toBe(5);
    expect(getMight(game.state, game.defs, elsewhere!, providers)).toBe(4);
    // The enemy defenders do not get it either.
    expect(getMight(game.state, game.defs, defenderA!, providers)).toBe(4);
  });

  it("gives nothing outside Combat", () => {
    const game = makeGame({ p1: { base: [farron.id, sergeant.id] } }, defs);
    const [, companion] = baseOf(game, "p1");
    expect(getMight(game.state, game.defs, companion!, providers)).toBe(4);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        { p1: { base: [farron.id, sergeant.id] }, p2: { base: [sergeant.id] } },
        defs,
      );
      const defender = baseOf(game, "p2")[0]!;
      toBattlefield(game, defender, 0);
      attack(game, [...baseOf(game, "p1")]);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
