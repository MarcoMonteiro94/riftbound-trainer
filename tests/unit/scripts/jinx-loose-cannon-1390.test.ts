import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { defsOf, free, makeGame, resolveAll, type Game } from "./lot-323/helpers";

const jinx = free("Jinx - Loose Cannon");
const filler = free("Demacian Diplomat");

const helperDef = (id: string, name: string): CardDefinition => ({
  id,
  name,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
});
const drawTwo = helperDef("draw-two-reaction", "Draw Two Reaction");
const empty = helperDef("empty-reaction", "Empty Reaction");
const defs = {
  ...defsOf(jinx, filler),
  [drawTwo.id]: drawTwo,
  [empty.id]: empty,
};
const scripts = [
  {
    name: drawTwo.name,
    abilities: [],
    keywords: [{ id: "reaction" }],
    effect: { kind: "draw", amount: 2 },
  },
  {
    name: empty.name,
    abilities: [],
    keywords: [{ id: "reaction" }],
    effect: { kind: "draw", amount: 0 },
  },
];

function toBeginning(hand: readonly CardDefinition[]) {
  const game: Game = makeGame(
    {
      p1: {
        legend: jinx.id,
        hand: hand.map(({ id }) => id),
        mainDeck: Array<string>(5).fill(filler.id),
      },
      p2: { mainDeck: Array<string>(5).fill(filler.id) },
    },
    defs,
    scripts,
  );
  game.apply({ type: "endTurn", seat: "p1" });
  game.apply({ type: "endTurn", seat: "p2" });
  return game;
}

describe("Jinx - Loose Cannon: At start of your Beginning Phase, draw 1 if you have one or fewer cards in your hand. (383.2.a.1)", () => {
  it("checks the hand on resolution: a response that raises it to 2 stops the draw", () => {
    const game = toBeginning([drawTwo]);
    // The play trigger is on the chain; p1 answers with a Reaction that draws 2.
    expect(game.state.chain.items).toHaveLength(1);
    game.play(drawTwo.id, { seat: "p1" });
    resolveAll(game);
    // drawTwo draws 2 and the Draw Phase draws 1; Jinx does not draw (hand 2 > 1).
    expect(game.state.players.p1.hand).toHaveLength(3);
  });

  it("checks the hand on resolution: a response that lowers it to 1 draws", () => {
    const game = toBeginning([empty, filler]);
    // Condition false at the trigger, but the Reaction leaves the hand with 1 card at resolution.
    game.play(empty.id, { seat: "p1" });
    resolveAll(game);
    // The Reaction leaves the hand at 1, Jinx draws 1, and the Draw Phase draws 1.
    expect(game.state.players.p1.hand).toHaveLength(3);
  });
});
