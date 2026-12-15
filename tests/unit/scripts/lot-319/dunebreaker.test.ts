import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle, type Game } from "./helpers";

const breaker = free("Dunebreaker");
const gust = free("Gust");
const defs = defsOf(breaker, gust);

function entersWithExtraCards(extra: number): Game {
  const game = makeGame(
    {
      p1: {
        hand: [breaker.id, ...Array<string>(extra).fill(gust.id)],
      },
    },
    defs,
  );
  game.play(breaker.id);
  return game;
}

describe("Dunebreaker: If you have two or fewer cards in your hand, I enter ready. When I hold, draw 2.", () => {
  it("is registered with the hand-size replacement and hold draw trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dunebreaker")).toBe(true);
    expect(CARD_SCRIPTS["Dunebreaker"]!.abilities).toMatchObject([
      {
        kind: "replacement",
        event: "enterBoard",
        filter: { self: true },
        condition: { kind: "handSize", whose: "you", compare: { op: "lte", value: 2 } },
      },
      {
        kind: "triggered",
        trigger: { event: "scored", method: "hold", filter: { self: true } },
        effect: { kind: "draw", amount: 2 },
      },
    ]);
  });

  it("enters ready with at most 2 cards left in hand, exhausted with 3", () => {
    const withTwo = entersWithExtraCards(2);
    const [readyUnit] = namedIn(withTwo, "p1", "base", breaker.id);
    expect(withTwo.state.cards[readyUnit!]!.exhausted).toBe(false);

    const withThree = entersWithExtraCards(3);
    const [tiredUnit] = namedIn(withThree, "p1", "base", breaker.id);
    expect(withThree.state.cards[tiredUnit!]!.exhausted).toBe(true);
  });

  it("draws 2 when it holds", () => {
    const game = makeGame(
      {
        p1: { base: [breaker.id], mainDeck: Array<string>(8).fill(gust.id) },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", breaker.id);
    placeAt(game, 0, "p1", [unit!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(3);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });
});
