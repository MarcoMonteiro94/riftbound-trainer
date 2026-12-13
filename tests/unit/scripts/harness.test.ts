import { expect, it } from "vitest";
import { hashState, type CardDefinitionMap } from "@/lib/sim/engine";
import { scenario } from "./harness";

const defs = {
  spell: {
    id: "spell",
    name: "Optional Draw",
    type: "spell",
    domains: [],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
} satisfies CardDefinitionMap;

it("resumes an optional spell after the remaining Priority pass and reproduces its state", () => {
  const run = () => {
    const game = scenario({ seed: 42, p1: { hand: ["spell"], mainDeck: ["spell"] } }, defs, [
      {
        name: "Optional Draw",
        abilities: [],
        effect: { kind: "may", step: { kind: "draw", amount: 1 } },
      },
    ]);
    game.play("spell");
    game.apply({ type: "passPriority", seat: "p1" });
    game.passBoth();
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    game.expectZone("p1", "hand", ["spell"]);
    game.expectZone("p1", "trash", ["spell"]);
    return hashState(game.state);
  };
  expect(run()).toBe(run());
});
