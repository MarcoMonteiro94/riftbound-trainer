import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const burst = free("Sprite Burst");
const gust = free("Gust");
const defs = defsOf(burst, gust);
const providers = DEFAULT_RULES.effectProviders;

describe("Sprite Burst: Play two ready 3 Might Sprite unit tokens with [Temporary].", () => {
  it("is registered with the two ready Temporary Sprite tokens", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sprite Burst")).toBe(true);
    expect(CARD_SCRIPTS["Sprite Burst"]!.effect).toMatchObject({
      kind: "playToken",
      token: "Sprite",
      count: 2,
      location: "chosen",
      exhausted: false,
      keywords: [{ id: "temporary" }],
    });
  });

  it("plays two ready 3 Might Sprite tokens with Temporary to your base", () => {
    const game = makeGame({ p1: { hand: [burst.id] } }, defs);
    game.play(burst.id);
    resolveAll(game);
    const tokens = namedIn(game, "p1", "base", "token:Sprite");
    expect(tokens).toHaveLength(2);
    for (const token of tokens) {
      expect(game.state.cards[token]).toMatchObject({
        token: true,
        controller: "p1",
        exhausted: false,
      });
      expect(getMight(game.state, game.defs, token, providers)).toBe(3);
      expect(keywordsOf(game.state, game.defs, token, providers)).toContainEqual({
        id: "temporary",
      });
    }
    expect(namedIn(game, "p2", "base", "token:Sprite")).toHaveLength(0);
  });

  it("Temporary kills both tokens at the start of the next Beginning Phase", () => {
    const game = makeGame(
      {
        p1: { hand: [burst.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.play(burst.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(2);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(2);
    game.apply({ type: "endTurn", seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(0);
  });
});
