import { describe, expect, it } from "vitest";
import { attack, defsOf, driveWith, free, makeGame, namedIn, unitDef } from "./helpers";

const oracle = free("Strigian Oracle");
const filler = unitDef("oracle-filler", 1);
const defs = defsOf(oracle, filler);

describe("Strigian Oracle: When I become exhausted, [Predict 1].", () => {
  it("predicts (looks at the top card) when moving exhausts it", () => {
    const game = makeGame(
      { p1: { base: [oracle.id], mainDeck: [filler.id, filler.id, filler.id] } },
      defs,
    );
    const [id] = namedIn(game, "p1", "base", oracle.id);
    expect(game.state.pendingDecision).toBeNull();
    attack(game, [id!]);
    const kinds: string[] = [];
    driveWith(game, (decision) => {
      kinds.push(decision.kind);
      if (decision.kind === "yesNo") return false;
      return [...(decision.options as readonly unknown[])].slice(0, 1);
    });
    expect(game.state.cards[id!]!.exhausted).toBe(true);
    expect(kinds).toEqual(["chooseObjects"]);
  });
});
