import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, HIDDEN_DEF_ID, keywordsOf, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "../lot-317/helpers";

const card = free("Windsinger");
const tiny = free("Daring Poro"); // Might 2, without [Deflect] (#1388)
const big = free("Beast Below"); // Might 8
const defs = defsOf(card, tiny, big);
const providers = DEFAULT_RULES.effectProviders;

function optionsOf(game: Game): readonly string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return decision.options as readonly string[];
}

describe("Windsinger: Hidden. When you play me, you may return another unit at a battlefield with 3 Might or less to its owner's hand.", () => {
  it("is registered with Hidden and the optional play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Windsinger")).toBe(true);
    expect(CARD_SCRIPTS["Windsinger"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Windsinger"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "may" },
    });
  });

  it("has Hidden and stays hidden from the opponent while in a Facedown Zone", () => {
    const game = makeGame({ p1: { hand: [card.id] }, p2: {} }, defs);
    const [unit] = namedIn(game, "p1", "hand", card.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers).some((k) => k.id === "hidden")).toBe(
      true,
    );
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[draft.battlefields[0]!.card]!.controller = "p1";
    });
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: unit!,
      battlefieldId: game.state.battlefields[0]!.card,
    });
    const facedown = game.state.battlefields[0]!.facedown!;
    expect(game.state.cards[facedown]!.defId).toBe(card.id);
    const opponent = projectState(game.state, "p2");
    const shown = opponent.battlefields[0]!.facedown!;
    expect(shown).not.toBe(facedown);
    expect(opponent.cards[shown]!.defId).toBe(HIDDEN_DEF_ID);
  });

  it("may return another unit at a battlefield with Might 3 or less, never one with more", () => {
    const game = makeGame(
      { p1: { hand: [card.id], base: [tiny.id] }, p2: { base: [tiny.id, big.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", tiny.id);
    const [theirSmall, theirBig] = namedIn(game, "p2", "base", tiny.id).concat(
      namedIn(game, "p2", "base", big.id),
    );
    placeAt(game, 0, "p2", [mine!, theirSmall!, theirBig!]);
    game.play(card.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([mine!, theirSmall!].sort());
    game.decide([theirSmall!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(namedIn(game, "p2", "hand", tiny.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).toContain(theirBig);
  });

  it("declining keeps every unit in play", () => {
    const game = makeGame({ p1: { hand: [card.id] }, p2: { base: [tiny.id] } }, defs);
    const [target] = namedIn(game, "p2", "base", tiny.id);
    placeAt(game, 0, "p2", [target!]);
    game.play(card.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, false);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(target);
  });

  it("only targets units at battlefields, not in Base", () => {
    const game = makeGame({ p1: { hand: [card.id] }, p2: { base: [tiny.id, tiny.id] } }, defs);
    const [atField, inBase] = namedIn(game, "p2", "base", tiny.id);
    placeAt(game, 0, "p2", [atField!]);
    game.play(card.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
    expect(game.state.players.p2.base).toContain(inBase);
    expect(namedIn(game, "p2", "hand", tiny.id)).toHaveLength(1);
  });
});
