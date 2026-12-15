import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  handOf,
  makeGame,
  namedIn,
  opponentsTurn,
  resolveAll,
  settle,
} from "./helpers";

const boon = free("Lunar Boon");
const gust = free("Gust");
const defs = defsOf(boon, gust);

describe("Lunar Boon: [Reaction]. Discard 1, then draw 2.", () => {
  it("is registered with the printed Reaction timing and the discard/draw effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lunar Boon")).toBe(true);
    expect(def("Lunar Boon").keywords).toEqual([{ id: "reaction" }]);
    expect(CARD_SCRIPTS["Lunar Boon"]!.effect).toEqual({
      kind: "sequence",
      steps: [
        { kind: "discard", amount: 1 },
        { kind: "draw", amount: 2 },
      ],
    });
  });

  it("discards a chosen card and draws 2", () => {
    const game = makeGame(
      {
        p1: {
          hand: [boon.id, gust.id, gust.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    const [first] = namedIn(game, "p1", "hand", gust.id);
    game.play(boon.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([first!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(handOf(game, "p1")).toHaveLength(3);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
  });

  it("is a Reaction: playable on the opponent's turn", () => {
    const game = makeGame(
      {
        p1: { hand: [boon.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    opponentsTurn(game);
    game.play(boon.id);
    settle(game);
    resolveAll(game);
    expect(handOf(game, "p1")).toHaveLength(2);
  });

  it("does nothing on discard with an empty hand but still draws 2", () => {
    const game = makeGame(
      { p1: { hand: [boon.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
    );
    const before = game.state.players.p1.mainDeck.length;
    game.play(boon.id);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.players.p1.mainDeck).toHaveLength(before - 2);
    expect(handOf(game, "p1")).toHaveLength(2);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [boon.id, gust.id, gust.id],
            mainDeck: Array<string>(4).fill(gust.id),
          },
        },
        defs,
      );
      game.play(boon.id);
      settle(game);
      const [first] = namedIn(game, "p1", "hand", gust.id);
      game.decide([first!]);
      resolveAll(game);
      return JSON.stringify(game.state);
    };
    expect(run()).toBe(run());
  });
});
