import { describe, expect, it } from "vitest";
import { defsOf, driveWith, free, makeGame, namedIn, unitDef } from "./helpers";

const chronomancer = free("Mysterious Chronomancer");
const filler = unitDef("chrono-filler", 1);
const defs = defsOf(chronomancer, filler);

describe("Mysterious Chronomancer: When you play me, [Predict 2]. [Disarm 2]", () => {
  it("looks at the top two cards when played", () => {
    const game = makeGame(
      { p1: { hand: [chronomancer.id], mainDeck: [filler.id, filler.id, filler.id] } },
      defs,
    );
    game.play(chronomancer.id);
    const seen: { kind: string; options: number }[] = [];
    driveWith(game, (decision) => {
      const options = [...(decision.options as readonly unknown[])];
      seen.push({ kind: decision.kind, options: options.length });
      return decision.kind === "chooseObjects" ? [] : options;
    });
    expect(seen[0]).toEqual({ kind: "chooseObjects", options: 2 });
    expect(namedIn(game, "p1", "base", chronomancer.id)).toHaveLength(1);
  });
});
