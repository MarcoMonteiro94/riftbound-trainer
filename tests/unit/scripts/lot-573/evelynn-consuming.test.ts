import { describe, expect, it } from "vitest";
import {
  defsOf,
  driveAuto,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  unitDef,
} from "./helpers";
import { mightOf } from "../lot-336/helpers";

const evelynn = free("Evelynn - Consuming");
const hidden = free("Bushwhack");
const filler = free("Gust");
const holder = unitDef("evc-holder", 2);
const defs = defsOf(evelynn, hidden, filler, holder);

function stage() {
  const game = makeGame(
    {
      p1: {
        base: [evelynn.id, holder.id],
        hand: [hidden.id, filler.id],
        mainDeck: Array<string>(6).fill(filler.id),
      },
      p2: { mainDeck: Array<string>(6).fill(filler.id) },
    },
    defs,
  );
  placeAt(game, 0, "p1", namedIn(game, "p1", "base", holder.id));
  game.edit((draft) => {
    draft.runePools.p1.universal = 1;
  });
  const field = game.state.battlefields[0]!.card;
  game.apply({
    type: "hide",
    seat: "p1",
    cardId: game.state.players.p1.hand[0]!,
    battlefieldId: field,
  });
  game.apply({ type: "endTurn", seat: "p1" } as never);
  driveAuto(game);
  game.apply({ type: "endTurn", seat: "p2" } as never);
  driveAuto(game);
  return game;
}

describe("Evelynn - Consuming: when you play a card from face down, ready me and give me +1 [Might] this turn.", () => {
  it("readies and buffs her when a facedown card is played", () => {
    const game = stage();
    const [id] = namedIn(game, "p1", "base", evelynn.id);
    game.edit((draft) => {
      draft.cards[id!]!.exhausted = true;
    });
    const base = mightOf(game, id!);
    game.apply({
      type: "playCard",
      seat: "p1",
      cardId: game.state.battlefields[0]!.facedown!,
    } as never);
    driveAuto(game);
    resolveAll(game);
    expect(game.state.cards[id!]!.exhausted).toBe(false);
    expect(mightOf(game, id!)).toBe(base + 1);
  });

  it("does nothing when a card is played from hand", () => {
    const game = stage();
    const [id] = namedIn(game, "p1", "base", evelynn.id);
    game.edit((draft) => {
      draft.cards[id!]!.exhausted = true;
    });
    const base = mightOf(game, id!);
    game.play(filler.id);
    driveAuto(game);
    expect(game.state.cards[id!]!.exhausted).toBe(true);
    expect(mightOf(game, id!)).toBe(base);
  });
});
