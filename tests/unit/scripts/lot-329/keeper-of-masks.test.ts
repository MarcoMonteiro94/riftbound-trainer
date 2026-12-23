import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const keeper = free("Keeper of Masks");
const gust = free("Gust");
const defs = defsOf(keeper, gust);
const providers = DEFAULT_RULES.effectProviders;

describe("Keeper of Masks: [Hidden]. [Temporary]. When you play me, play two Reflection unit tokens here. They become copies of me.", () => {
  it("is registered with Hidden, Temporary and the two-copy token trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Keeper of Masks")).toBe(true);
    expect(CARD_SCRIPTS["Keeper of Masks"]!.keywords).toEqual([
      { id: "hidden" },
      { id: "temporary" },
    ]);
    expect(CARD_SCRIPTS["Keeper of Masks"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "playToken", token: "Reflection", count: 2, location: "here" },
          { kind: "doThis", step: { kind: "copyTraits", from: "self" } },
        ],
      },
    });
  });

  it("plays two tokens that become copies of Keeper here, without triggering again", () => {
    const game = makeGame({ p1: { hand: [keeper.id] } }, defs);
    game.play(keeper.id);
    resolveAll(game);
    const keeperId = namedIn(game, "p1", "base", keeper.id)[0]!;
    expect(game.state.players.p1.base).toHaveLength(3);
    const tokens = game.state.players.p1.base.filter((id) => id !== keeperId);
    expect(tokens).toHaveLength(2);
    for (const token of tokens) {
      expect(game.state.cards[token]).toMatchObject({
        defId: keeper.id,
        token: true,
        controller: "p1",
      });
      const keywords = keywordsOf(game.state, game.defs, token, providers).map(({ id }) => id);
      expect(keywords).toEqual(expect.arrayContaining(["hidden", "temporary"]));
      expect(getMight(game.state, game.defs, token, providers)).toBe(1);
    }
  });

  it("plays the tokens at the battlefield where Keeper was played", () => {
    const game = makeGame(
      { p1: { hand: [keeper.id], base: [free("Mind Rune").id] } },
      defsOf(keeper, free("Mind Rune"), gust),
    );
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
    });
    game.play(keeper.id, { location: { kind: "battlefield", id: field } });
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toHaveLength(3);
    expect(namedIn(game, "p1", "base", keeper.id)).toHaveLength(0);
  });

  it("Temporary kills the copies at the start of their controller's next Beginning Phase", () => {
    const game = makeGame(
      {
        p1: {
          hand: [keeper.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.play(keeper.id);
    resolveAll(game);
    expect(game.state.players.p1.base).toHaveLength(3);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(game.state.players.p1.base).toHaveLength(3);
    game.apply({ type: "endTurn", seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p1.base).toHaveLength(0);
  });
});
