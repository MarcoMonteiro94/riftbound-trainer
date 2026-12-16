import { describe, expect, it } from "vitest";
import {
  defsOf,
  driveAuto,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  placeAt,
  resolveAll,
  unitDef,
} from "./helpers";

const evelynn = free("Evelynn - Agony's Embrace");
const hidden = free("Bushwhack");
const filler = free("Gust");
const holder = unitDef("evelynn-holder", 2);
const defs = defsOf(evelynn, hidden, filler, holder);

function stage(hides = 1) {
  const game = makeGame(
    {
      p1: {
        legend: evelynn.id,
        base: [holder.id],
        hand: Array<string>(hides).fill(hidden.id),
        mainDeck: Array<string>(6).fill(filler.id),
      },
      // An empty deck would end the game when p2 draws.
      p2: { mainDeck: Array<string>(6).fill(filler.id) },
    },
    defs,
  );
  // Control follows presence: a unit holds the battlefield so the facedown card stays.
  placeAt(game, 0, "p1", namedIn(game, "p1", "base", holder.id));
  game.edit((draft) => {
    draft.runePools.p1.universal = hides;
  });
  const field = game.state.battlefields[0]!.card;
  for (const card of [...game.state.players.p1.hand]) {
    game.apply({ type: "hide", seat: "p1", cardId: card, battlefieldId: field });
  }
  return game;
}

/** Ends p1's turn, and p2's too when `backToP1`, so the hidden card may be played. */
function passTurns(game: ReturnType<typeof stage>, backToP1: boolean) {
  game.apply({ type: "endTurn", seat: "p1" } as never);
  driveAuto(game);
  if (backToP1) {
    game.apply({ type: "endTurn", seat: "p2" } as never);
    driveAuto(game);
  }
}

const playFacedown = (game: ReturnType<typeof stage>) =>
  game.apply({
    type: "playCard",
    seat: "p1",
    cardId: game.state.battlefields[0]!.facedown!,
  } as never);

describe("Evelynn - Agony's Embrace: once each turn, when you play a card from face down, draw 1 (then discard 1 on an opponent's turn).", () => {
  it("draws 1 when a card is played from face down on your turn", () => {
    const game = stage();
    passTurns(game, true);
    const before = game.state.players.p1.hand.length;
    playFacedown(game);
    driveAuto(game);
    resolveAll(game);
    expect(game.state.players.p1.hand.length).toBe(before + 1);
  });

  it("draws then discards 1 when played from face down on an opponent's turn", () => {
    const game = stage();
    passTurns(game, false);
    opponentsTurn(game);
    const before = game.state.players.p1.hand.length;
    const trash = game.state.players.p1.trash.length;
    playFacedown(game);
    driveAuto(game);
    resolveAll(game);
    expect(game.state.players.p1.hand.length).toBe(before);
    // The discard is the only extra card in the trash besides the spell itself.
    expect(game.state.players.p1.trash.length).toBe(trash + 2);
    expect(namedIn(game, "p1", "trash", hidden.id)).toHaveLength(1);
  });
});
