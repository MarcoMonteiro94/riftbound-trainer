import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  hideCard,
  HIDDEN_DUMMY,
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  playOut,
  resolveAll,
  setPool,
} from "./helpers";

const ember = free("Ember Monk");
const poro = free("Daring Poro");
const defs = defsOf(ember, HIDDEN_DUMMY, poro);

describe("Ember Monk: When you play a card from [Hidden], give me +2 Might this turn.", () => {
  it("is registered with the play-from-facedown trigger", () => {
    expect(CARD_SCRIPTS["Ember Monk"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        condition: { kind: "playOrigin", origin: "facedown" },
      },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    });
  });

  it("gives +2 Might this turn when you play a card from face down", () => {
    const game = makeGame(
      { p1: { base: [ember.id], hand: [HIDDEN_DUMMY.id], mainDeck: [] } },
      defs,
    );
    const [emberId] = namedIn(game, "p1", "base", ember.id);
    const handCard = game.state.players.p1.hand[0]!;
    const facedown = hideCard(game, "p1", handCard);
    expect(mightOf(game, emberId!)).toBe(4);
    game.apply({ type: "playCard", seat: "p1", cardId: facedown });
    playOut(game);
    expect(mightOf(game, emberId!)).toBe(6);
  });

  it("does not trigger when the card is played from hand", () => {
    const game = makeGame({ p1: { base: [ember.id], hand: [poro.id], mainDeck: [] } }, defs);
    const [emberId] = namedIn(game, "p1", "base", ember.id);
    setPool(game, 1);
    game.play(poro.id);
    resolveAll(game);
    expect(mightOf(game, emberId!)).toBe(4);
  });

  it("does not trigger when the opponent plays a card from face down", () => {
    const game = makeGame(
      {
        p1: { base: [ember.id] },
        p2: { hand: [HIDDEN_DUMMY.id] },
      },
      defs,
    );
    const [emberId] = namedIn(game, "p1", "base", ember.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const handCard = game.state.players.p2.hand[0]!;
    const facedown = hideCard(game, "p2", handCard);
    game.apply({ type: "playCard", seat: "p2", cardId: facedown });
    playOut(game);
    expect(mightOf(game, emberId!)).toBe(4);
  });
});
