import { describe, expect, it } from "vitest";
import { defsOf, driveWith, free, makeGame, namedIn, setPool, unitDef } from "./helpers";

const scope = free("Scrutinizing Scope");
const topUnit = unitDef("scope-unit", 2);
const defs = defsOf(scope, topUnit);

function guess(answer: string) {
  const game = makeGame(
    { p1: { base: [scope.id], mainDeck: [topUnit.id, topUnit.id, topUnit.id] }, p2: {} },
    defs,
  );
  setPool(game, 1);
  const [id] = namedIn(game, "p1", "base", scope.id);
  const hand = game.state.players.p1.hand.length;
  game.apply({ type: "activateAbility", seat: "p1", sourceId: id!, abilityId: "guessTopCard" });
  driveWith(game, (decision) =>
    decision.kind === "chooseOption" ? answer : [decision.options[0]],
  );
  return { game, hand };
}

describe("Scrutinizing Scope: an opponent guesses a card type. Reveal the top card. If it has that type, recycle it. Otherwise, draw it.", () => {
  it("recycles the top card when the guess is right", () => {
    const { game, hand } = guess("Unit");
    expect(game.state.players.p1.hand.length).toBe(hand);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
  });

  it("draws the top card when the guess is wrong", () => {
    const { game, hand } = guess("Spell");
    expect(game.state.players.p1.hand.length).toBe(hand + 1);
    expect(namedIn(game, "p1", "hand", topUnit.id)).toHaveLength(1);
  });
});
