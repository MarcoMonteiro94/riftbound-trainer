import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import type { CardDefinition } from "@/lib/sim/engine";
import { defsOf, driveWith, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const shakedown = free("Shakedown");
const gust = free("Gust");
const poro = free("Daring Poro");
const big: CardDefinition = {
  id: "big-unit",
  name: "Big Unit",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 9,
  tags: [],
};
const defs = defsOf(shakedown, gust, poro, big);

function stage() {
  const game = makeGame(
    {
      p1: { hand: [shakedown.id], mainDeck: Array<string>(4).fill(gust.id) },
      p2: { base: [big.id], mainDeck: [] },
    },
    defs,
  );
  const [target] = namedIn(game, "p2", "base", big.id);
  return { game, target: target! };
}

describe("Shakedown: [Reaction]. Choose an enemy unit. Deal 6 to it unless its controller has you draw 2.", () => {
  it("is registered with the controller choice between draw 2 and deal 6", () => {
    expect(CARD_SCRIPTS["Shakedown"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", controller: "enemy" }, bind: "unit" },
        { kind: "chooseOption", chooser: { controllerOf: { bound: "unit" } } },
        { kind: "if", condition: { kind: "boundIs" } },
      ],
    });
  });

  it("asks the unit's controller, who can let Shakedown's controller draw 2", () => {
    const { game, target } = stage();
    const handBefore = game.state.players.p1.hand.length;
    game.play(shakedown.id);
    const choices: { seat: string; options: readonly string[] }[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [target];
      if (decision.kind === "chooseOption") {
        choices.push({ seat: decision.seat, options: decision.options as readonly string[] });
        return "Have them draw 2";
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(choices).toHaveLength(1);
    expect(choices[0]!.seat).toBe("p2");
    expect(choices[0]!.options).toHaveLength(2);
    expect(game.state.players.p1.hand.length).toBe(handBefore - 1 + 2);
    expect(game.state.cards[target]!.damage).toBe(0);
  });

  it("deals 6 when the unit's controller declines to let them draw 2", () => {
    const { game, target } = stage();
    const handBefore = game.state.players.p1.hand.length;
    game.play(shakedown.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [target];
      if (decision.kind === "chooseOption") return "It takes 6 damage";
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(game.state.cards[target]!.damage).toBe(6);
    expect(game.state.players.p1.hand.length).toBe(handBefore - 1);
  });

  it("rejects when there is no enemy unit to choose", () => {
    const game = makeGame(
      { p1: { hand: [shakedown.id], base: [poro.id] }, p2: { base: [] } },
      defs,
    );
    expect(rejectionOf(() => game.play(shakedown.id)).code).toBe("no_legal_targets");
  });

  it("does not choose a friendly unit as a target", () => {
    const game = makeGame(
      { p1: { hand: [shakedown.id], base: [poro.id] }, p2: { base: [] } },
      defs,
    );
    expect(rejectionOf(() => game.play(shakedown.id)).code).toBe("no_legal_targets");
  });
});
