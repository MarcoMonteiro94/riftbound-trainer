import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const queen = free("Sprite Queen");
const gust = free("Gust");
const defs = defsOf(queen, gust);
const providers = DEFAULT_RULES.effectProviders;

describe("Sprite Queen: When you play me or at the start of your Beginning Phase, play a ready 3 Might Sprite token with [Temporary] to your base.", () => {
  it("is registered with the play and Beginning Phase triggers", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sprite Queen")).toBe(true);
    expect(CARD_SCRIPTS["Sprite Queen"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "playToken", token: "Sprite", count: 1, exhausted: false },
      },
      {
        kind: "triggered",
        trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
        effect: { kind: "playToken", token: "Sprite", count: 1, exhausted: false },
      },
    ]);
  });

  it("plays a ready 3 Might Sprite with Temporary when played", () => {
    const game = makeGame({ p1: { hand: [queen.id] } }, defs);
    game.play(queen.id);
    resolveAll(game);
    const tokens = namedIn(game, "p1", "base", "token:Sprite");
    expect(tokens).toHaveLength(1);
    const token = tokens[0]!;
    expect(game.state.cards[token]).toMatchObject({ token: true, exhausted: false });
    expect(getMight(game.state, game.defs, token, providers)).toBe(3);
    expect(keywordsOf(game.state, game.defs, token, providers)).toContainEqual({
      id: "temporary",
    });
  });

  it("plays another Sprite at the start of your next Beginning Phase", () => {
    const game = makeGame(
      {
        p1: { hand: [queen.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.play(queen.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(1);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    const tokens = namedIn(game, "p1", "base", "token:Sprite");
    expect(tokens).toHaveLength(1);
    expect(game.state.cards[tokens[0]!]).toMatchObject({ token: true, exhausted: false });
  });
});
