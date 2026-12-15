import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, optionsOf, resolveAll, settle, def } from "./helpers";

const colossus = free("Jeweled Colossus");
const gust = free("Gust");
const defs = defsOf(colossus, gust, def("Mind Rune"));
const providers = DEFAULT_RULES.effectProviders;

describe("Jeweled Colossus: [Vision]. [Shield][>]", () => {
  it("is registered with Vision and Shield", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Jeweled Colossus")).toBe(true);
    const game = makeGame({ p1: { base: [colossus.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", colossus.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([
      { id: "vision" },
      { id: "shield", value: 1 },
    ]);
  });

  it("looks at the top card of the Main Deck when played and may keep it", () => {
    const game = makeGame(
      { p1: { hand: [colossus.id], mainDeck: [gust.id, gust.id] }, p2: { mainDeck: [gust.id] } },
      defs,
    );
    const top = game.state.players.p1.mainDeck[0]!;
    game.play(colossus.id);
    settle(game);
    expect(optionsOf(game)).toEqual([top]);
    game.decide([]);
    resolveAll(game);
    expect(game.state.players.p1.mainDeck[0]).toBe(top);
    expect(namedIn(game, "p1", "base", colossus.id)).toHaveLength(1);
  });

  it("can recycle the top card to the bottom of the Main Deck", () => {
    const game = makeGame(
      { p1: { hand: [colossus.id], mainDeck: [gust.id, gust.id] }, p2: { mainDeck: [gust.id] } },
      defs,
    );
    const top = game.state.players.p1.mainDeck[0]!;
    game.play(colossus.id);
    settle(game);
    game.decide([top]);
    resolveAll(game);
    const deck = game.state.players.p1.mainDeck;
    expect(deck).toHaveLength(2);
    expect(deck.at(-1)).not.toBe(top);
    expect(game.state.cards[deck.at(-1)!]!.defId).toBe(gust.id);
  });
});
