import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const scorch = free("Scorchclaw");
const gust = free("Gust");
const defs = defsOf(scorch, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Scorchclaw: [Hunt 2]. [Level 3][>] I have +1 Might and enter ready.", () => {
  it("is registered with Hunt 2 and Level 3", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Scorchclaw")).toBe(true);
    expect(CARD_SCRIPTS["Scorchclaw"]!.keywords).toContainEqual({ id: "hunt", value: 2 });
    expect(CARD_SCRIPTS["Scorchclaw"]!.keywords).toContainEqual(
      expect.objectContaining({ id: "level", value: 3 }),
    );
  });

  it("with 0 XP has 3 Might and enters exhausted", () => {
    const game = makeGame({ p1: { hand: [scorch.id] } }, defs);
    game.play(scorch.id);
    const [unit] = namedIn(game, "p1", "base", scorch.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(mightOf(game, unit!)).toBe(3);
  });

  it("with 2 XP is still below Level 3", () => {
    const game = makeGame({ p1: { hand: [scorch.id] } }, defs);
    game.edit((draft) => {
      draft.players.p1.xp = 2;
    });
    game.play(scorch.id);
    const [unit] = namedIn(game, "p1", "base", scorch.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(mightOf(game, unit!)).toBe(3);
  });

  it("with 3+ XP has 4 Might and enters ready", () => {
    const game = makeGame({ p1: { hand: [scorch.id] } }, defs);
    game.edit((draft) => {
      draft.players.p1.xp = 3;
    });
    game.play(scorch.id);
    const [unit] = namedIn(game, "p1", "base", scorch.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("Hunt 2 gains 2 XP when it conquers", () => {
    const game = makeGame(
      { p1: { base: [scorch.id], mainDeck: Array<string>(4).fill(gust.id) } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", scorch.id);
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
