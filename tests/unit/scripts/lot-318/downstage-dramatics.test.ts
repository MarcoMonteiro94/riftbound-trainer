import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { answer, def, defsOf, makeGame, namedIn, opponentsTurn, resolveAll } from "./helpers";

const spell = def("Downstage Dramatics");
const rune = def("Mind Rune");
const card = def("Gust");
const defs = defsOf(spell, rune, card);

function play({
  pay,
  opponentTurn = false,
  runes = 4,
}: {
  pay: boolean;
  opponentTurn?: boolean;
  runes?: number;
}) {
  const game = makeGame(
    {
      p1: {
        hand: [spell.id],
        runes: Array<string>(runes).fill(rune.id),
        mainDeck: Array<string>(4).fill(card.id),
      },
      p2: { mainDeck: Array<string>(4).fill(card.id) },
    },
    defs,
  );
  if (opponentTurn) opponentsTurn(game);
  const baseCost = game.state.players.p1.base.slice(0, 2).map((runeId) => ({
    runeId,
    ability: "exhaust" as const,
  }));
  game.play(spell.id, { payWith: baseCost, seat: "p1" });
  if (game.state.pendingDecision) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, pay);
  }
  resolveAll(game);
  return game;
}

describe("Downstage Dramatics: [Reaction]. [Repeat] [2]. Draw 1.", () => {
  it("is registered with Repeat [2] and the printed Reaction timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Downstage Dramatics")).toBe(true);
    expect(CARD_SCRIPTS["Downstage Dramatics"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 2 } },
    ]);
    expect(def("Downstage Dramatics").keywords).toEqual([{ id: "reaction" }]);
  });

  it("draws 1 without paying the optional Repeat cost", () => {
    const game = play({ pay: false });
    expect(namedIn(game, "p1", "hand", card.id)).toHaveLength(1);
    const exhausted = game.state.players.p1.base.filter((id) => game.state.cards[id]!.exhausted);
    expect(exhausted).toHaveLength(2);
  });

  it("draws 2 when Repeat [2] is paid", () => {
    const game = play({ pay: true });
    expect(namedIn(game, "p1", "hand", card.id)).toHaveLength(2);
    const exhausted = game.state.players.p1.base.filter((id) => game.state.cards[id]!.exhausted);
    expect(exhausted).toHaveLength(4);
  });

  it("is not offered Repeat when the extra cost cannot be paid", () => {
    const game = play({ pay: false, runes: 2 });
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "hand", card.id)).toHaveLength(1);
  });

  it("is a [Reaction]: draws on the opponent's turn", () => {
    const game = play({ pay: false, opponentTurn: true });
    expect(namedIn(game, "p1", "hand", card.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
  });

  it("replays deterministically", () => {
    expect(hashState(play({ pay: true }).state)).toBe(hashState(play({ pay: true }).state));
  });
});
