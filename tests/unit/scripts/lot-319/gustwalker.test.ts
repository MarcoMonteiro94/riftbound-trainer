import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const gustwalker = free("Gustwalker");
const gust = free("Gust");
const defs = defsOf(gustwalker, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);
const keywords = (game: Game, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers);

describe("Gustwalker: [Hunt 2]. [Level 3][>] I have +1 Might and [Ganking].", () => {
  it("is registered with Hunt 2 and Level 3", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Gustwalker")).toBe(true);
    expect(CARD_SCRIPTS["Gustwalker"]!.keywords).toContainEqual({ id: "hunt", value: 2 });
    expect(CARD_SCRIPTS["Gustwalker"]!.keywords).toContainEqual(
      expect.objectContaining({ id: "level", value: 3 }),
    );
  });

  it("with 0 XP has 3 Might and no Ganking", () => {
    const game = makeGame({ p1: { hand: [gustwalker.id] } }, defs);
    game.play(gustwalker.id);
    const [unit] = namedIn(game, "p1", "base", gustwalker.id);
    expect(mightOf(game, unit!)).toBe(3);
    expect(keywords(game, unit!).map(({ id }) => id)).not.toContain("ganking");
  });

  it("with 2 XP is still below Level 3", () => {
    const game = makeGame({ p1: { hand: [gustwalker.id] } }, defs);
    game.edit((draft) => {
      draft.players.p1.xp = 2;
    });
    game.play(gustwalker.id);
    const [unit] = namedIn(game, "p1", "base", gustwalker.id);
    expect(mightOf(game, unit!)).toBe(3);
    expect(keywords(game, unit!).map(({ id }) => id)).not.toContain("ganking");
  });

  it("with 3+ XP has +1 Might and Ganking", () => {
    const game = makeGame({ p1: { hand: [gustwalker.id] } }, defs);
    game.edit((draft) => {
      draft.players.p1.xp = 3;
    });
    game.play(gustwalker.id);
    const [unit] = namedIn(game, "p1", "base", gustwalker.id);
    expect(mightOf(game, unit!)).toBe(4);
    expect(keywords(game, unit!).map(({ id }) => id)).toContain("ganking");
  });

  it("Hunt 2 gains 2 XP when it conquers", () => {
    const game = makeGame(
      { p1: { base: [gustwalker.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", gustwalker.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(2);
  });
});
