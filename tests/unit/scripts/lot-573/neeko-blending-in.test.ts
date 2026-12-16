import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { defsOf, driveWith, free, killSpell, makeGame, namedIn, resolveAll } from "./helpers";

const neeko = free("Neeko - Blending In");
const legend = (id: string): CardDefinition => ({
  id,
  name: id,
  type: "legend",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
});
const starting = legend("neeko-starting");
const sideA = legend("neeko-side-a");
const sideB = legend("neeko-side-b");
const defs = defsOf(neeko, killSpell, starting, sideA, sideB);

// Moving a card between zones re-creates it, so compare by definition.
const zoneDefs = (game: ReturnType<typeof stage>["game"], zone: "legendZone" | "sideLegends") =>
  (game.state.players.p1[zone] ?? []).map((id) => game.state.cards[id]!.defId);

function stage() {
  const game = makeGame(
    {
      p1: {
        hand: [neeko.id, killSpell.id],
        legend: starting.id,
        sideLegends: [sideA.id, sideB.id],
      },
    },
    defs,
  );
  const [a] = namedIn(game, "p1", "sideLegends" as never, sideA.id);
  return { game, a: a! };
}

describe("Neeko - Blending In: when played, borrow one of the side legends into the Legend Zone while she is on the board.", () => {
  it("moves the chosen side legend into the Legend Zone", () => {
    const { game, a } = stage();
    game.play(neeko.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [a];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(zoneDefs(game, "legendZone")).toEqual([starting.id, sideA.id]);
    expect(zoneDefs(game, "sideLegends")).toEqual([sideB.id]);
  });

  it("returns the borrowed legend to the side legends when Neeko leaves the board", () => {
    const { game, a } = stage();
    game.play(neeko.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [a];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    game.play(killSpell.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(zoneDefs(game, "legendZone")).toEqual([starting.id]);
    expect(zoneDefs(game, "sideLegends").sort()).toEqual([sideA.id, sideB.id]);
  });
});
