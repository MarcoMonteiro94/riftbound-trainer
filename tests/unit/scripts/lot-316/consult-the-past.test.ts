import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cast, def, defsOf, free, makeGame, namedIn, opponentsTurn } from "./helpers";

const consult = free("Consult the Past");
const gust = free("Gust");
const defs = defsOf(consult, gust, def("Mind Rune"));

describe("Consult the Past: [Hidden]. [Reaction]. Draw 2.", () => {
  it("is registered with Hidden and the printed Reaction timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Consult the Past")).toBe(true);
    expect(CARD_SCRIPTS["Consult the Past"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(def("Consult the Past").keywords).toEqual([{ id: "reaction" }]);
  });

  it("draws 2 cards", () => {
    const game = makeGame(
      { p1: { hand: [consult.id], mainDeck: [gust.id, gust.id, gust.id] } },
      defs,
    );
    cast(game, consult.id);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
    expect(namedIn(game, "p1", "mainDeck", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", consult.id)).toHaveLength(1);
  });

  it("is a [Reaction]: playable on the opponent's turn", () => {
    const game = makeGame(
      { p1: { hand: [consult.id], mainDeck: [gust.id, gust.id] }, p2: { mainDeck: [gust.id] } },
      defs,
    );
    opponentsTurn(game);
    cast(game, consult.id);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
  });

  it("can be hidden and stays hidden from the opponent", () => {
    const game = makeGame(
      { p1: { hand: [consult.id], base: [gust.id] }, p2: { mainDeck: [gust.id] } },
      defs,
    );
    const card = game.state.players.p1.hand[0]!;
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.runePools.p1.universal = 1;
    });
    game.apply({ type: "hide", seat: "p1", cardId: card, battlefieldId: field });
    const facedown = game.state.battlefields[0]!.facedown!;
    expect(game.state.cards[facedown]!.defId).toBe(consult.id);
    const opponent = projectState(game.state, "p2");
    expect(opponent.cards[opponent.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
  });

  it("still draws what it can with an empty deck without throwing", () => {
    const game = makeGame({ p1: { hand: [consult.id] } }, defs);
    cast(game, consult.id);
    expect(game.state.players.p1.hand).toEqual([]);
  });
});
