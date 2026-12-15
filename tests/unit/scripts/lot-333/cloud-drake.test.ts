import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const drake = free("Cloud Drake");
const gust = free("Gust");
const defs = defsOf(drake, gust);

describe("Cloud Drake: When you play me, draw 1.", () => {
  it("is registered with the play trigger that draws 1", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Cloud Drake")).toBe(true);
    expect(CARD_SCRIPTS["Cloud Drake"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("draws 1 for its controller when played", () => {
    const game = makeGame(
      {
        p1: { hand: [drake.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.play(drake.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", drake.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", gust.id)).toHaveLength(0);
  });

  it("draws 1 for the opponent who plays their own Cloud Drake", () => {
    const game = makeGame(
      {
        p1: { mainDeck: Array<string>(4).fill(gust.id) },
        p2: { hand: [drake.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
    });
    game.play(drake.id, { seat: "p2" });
    resolveAll(game);
    expect(namedIn(game, "p2", "base", drake.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
