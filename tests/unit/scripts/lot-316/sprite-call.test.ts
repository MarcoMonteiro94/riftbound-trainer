import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, HIDDEN_DEF_ID, keywordsOf, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
} from "./helpers";

const call = free("Sprite Call");
const defs = defsOf(call, def("Mind Rune"));
const providers = DEFAULT_RULES.effectProviders;

describe("Sprite Call: [Hidden]. [Action]. Play a ready 3 Might Sprite token with [Temporary].", () => {
  it("is registered with Hidden and the printed [Action] timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sprite Call")).toBe(true);
    expect(CARD_SCRIPTS["Sprite Call"]!.keywords).toEqual([{ id: "hidden" }]);
    expect((CARD_SCRIPTS["Sprite Call"]!.effect as { exhausted?: boolean }).exhausted).toBe(false);
  });

  it("plays a ready 3 Might Sprite token in the base with [Temporary]", () => {
    const game = makeGame({ p1: { hand: [call.id] } }, defs);
    game.play(call.id);
    resolveAll(game);
    const tokens = namedIn(game, "p1", "base", "token:Sprite");
    expect(tokens).toHaveLength(1);
    const token = tokens[0]!;
    expect(game.state.cards[token]).toMatchObject({ token: true, exhausted: false });
    expect(keywordsOf(game.state, game.defs, token, providers)).toContainEqual({ id: "temporary" });
    expect(game.defs[game.state.cards[token]!.defId]!.might).toBe(3);
    expect(namedIn(game, "p1", "trash", call.id)).toHaveLength(1);
  });

  it("is an [Action]: cannot be played on the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [call.id] } }, defs);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(call.id, { seat: "p1" })).code).toBe("invalid_timing");
  });

  it("can be hidden and stays hidden from the opponent", () => {
    const game = makeGame(
      { p1: { hand: [call.id], base: [def("Mind Rune").id] }, p2: {} },
      defsOf(call, def("Mind Rune"), free("Gust")),
    );
    const card = game.state.players.p1.hand[0]!;
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.runePools.p1.universal = 1;
    });
    game.apply({ type: "hide", seat: "p1", cardId: card, battlefieldId: field });
    const facedown = game.state.battlefields[0]!.facedown!;
    expect(game.state.cards[facedown]!.defId).toBe(call.id);
    const opponent = projectState(game.state, "p2");
    expect(opponent.cards[opponent.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
  });
});
