import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle, type Game } from "./helpers";

const benefactor = free("Eminent Benefactor");
const gust = free("Gust");
const defs = defsOf(benefactor, gust);

const goldTokens = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "base", "token:Gold");

describe("Eminent Benefactor: When I hold, play two Gold gear tokens exhausted.", () => {
  it("is registered with the hold trigger and two exhausted Gold tokens", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Eminent Benefactor")).toBe(true);
    expect(CARD_SCRIPTS["Eminent Benefactor"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", count: 2, location: "base", exhausted: true },
    });
  });

  it("plays two Gold tokens exhausted when it holds its battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [benefactor.id], mainDeck: Array<string>(8).fill(gust.id) },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", benefactor.id);
    placeAt(game, 0, "p1", [unit!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    const gold = goldTokens(game, "p1");
    expect(gold).toHaveLength(2);
    for (const token of gold) {
      expect(game.state.cards[token]).toMatchObject({ token: true, exhausted: true });
      expect(game.defs[game.state.cards[token]!.defId]).toMatchObject({
        name: "Gold",
        type: "gear",
      });
    }
    expect(goldTokens(game, "p2")).toHaveLength(0);
  });
});
