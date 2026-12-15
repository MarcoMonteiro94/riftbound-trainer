import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const crowd = free("Crowd Favorite");
const gust = free("Gust");
const defs = defsOf(crowd, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Crowd Favorite: [Hunt]. Spend 2 XP: Buff me.", () => {
  it("is registered with Hunt and the XP activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Crowd Favorite")).toBe(true);
    expect(CARD_SCRIPTS["Crowd Favorite"]!.keywords).toEqual([{ id: "hunt" }]);
    expect(CARD_SCRIPTS["Crowd Favorite"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { spendXp: 2 },
      effect: { kind: "buff", target: "self" },
    });
  });

  it("has Hunt 1 on the board and gains 1 XP when it conquers", () => {
    const game = makeGame(
      { p1: { base: [crowd.id], mainDeck: Array<string>(4).fill(gust.id) }, p2: {} },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", crowd.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([{ id: "hunt", value: 1 }]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(1);
  });

  it("spends 2 XP to buff itself", () => {
    const game = makeGame({ p1: { base: [crowd.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", crowd.id);
    game.edit((draft) => {
      draft.players.p1.xp = 2;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: unit!,
      abilityId: "spendXpBuffSelf",
    });
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(0);
    expect(game.state.cards[unit!]!.counters).toEqual({ buff: 1 });
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("rejects without 2 XP", () => {
    const game = makeGame({ p1: { base: [crowd.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", crowd.id);
    game.edit((draft) => {
      draft.players.p1.xp = 1;
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: unit!,
          abilityId: "spendXpBuffSelf",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
