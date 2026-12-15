import { describe, expect, it } from "vitest";
import { keywordsOf, DEFAULT_RULES } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, settle } from "./helpers";

const sprite = free("Sprite // Buff");
const gust = free("Gust");
const defs = defsOf(sprite, gust);
const providers = DEFAULT_RULES.effectProviders;

describe("Sprite // Buff: [Temporary].", () => {
  it("is registered with Temporary", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sprite // Buff")).toBe(true);
    expect(CARD_SCRIPTS["Sprite // Buff"]!.keywords).toContainEqual({ id: "temporary" });
  });

  it("dies at the start of its controller's Beginning Phase before scoring", () => {
    const game = makeGame(
      {
        p1: { hand: [sprite.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.play(sprite.id);
    const [unit] = namedIn(game, "p1", "base", sprite.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toContainEqual({
      id: "temporary",
    });
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    expect(namedIn(game, "p1", "base", sprite.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", sprite.id)).toHaveLength(1);
    expect(game.state.players.p1.points).toBeGreaterThanOrEqual(0);
  });
});
