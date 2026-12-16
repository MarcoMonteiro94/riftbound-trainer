import { describe, expect, it } from "vitest";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  resolveAll,
  unitDef,
  killSpell,
} from "./helpers";

const guardian = free("Clocktower Guardian");
const filler = unitDef("clock-filler", 1);
const defs = defsOf(guardian, filler, killSpell);

describe("Clocktower Guardian: When you play me or when I hold, [Predict 3]. [Deathknell] Banish the top card of your Main Deck. You may play it, ignoring its Energy cost.", () => {
  it("predicts 3 when played", () => {
    const game = makeGame(
      { p1: { hand: [guardian.id], mainDeck: Array<string>(5).fill(filler.id) } },
      defs,
    );
    game.play(guardian.id);
    let first: { kind: string; options: number } | undefined;
    driveWith(game, (decision) => {
      const options = [...(decision.options as readonly unknown[])];
      first ??= { kind: decision.kind, options: options.length };
      return decision.kind === "chooseObjects" ? [] : options;
    });
    expect(first).toEqual({ kind: "chooseObjects", options: 3 });
  });

  it("banishes the top card when it dies and plays it for free when accepted", () => {
    const game = makeGame(
      {
        p1: {
          hand: [killSpell.id],
          base: [guardian.id],
          mainDeck: [filler.id, filler.id, filler.id],
        },
      },
      defs,
    );
    const [id] = namedIn(game, "p1", "base", guardian.id);
    game.play(killSpell.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [id!];
      return [...(decision.options as readonly unknown[])];
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "base", filler.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", guardian.id)).toHaveLength(1);
  });
});
