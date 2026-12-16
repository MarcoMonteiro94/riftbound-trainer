import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  goldTokens,
  hideCard,
  HIDDEN_DUMMY,
  makeGame,
  namedIn,
  playOut,
  resolveAll,
  setPool,
} from "./helpers";

const broker = free("Black Market Broker");
const poro = free("Daring Poro");
const defs = defsOf(broker, HIDDEN_DUMMY, poro);

describe("Black Market Broker: When you play a card from face down, play a Gold gear token exhausted.", () => {
  it("is registered with the play-from-facedown trigger and Gold token", () => {
    expect(CARD_SCRIPTS["Black Market Broker"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        condition: { kind: "playOrigin", origin: "facedown" },
      },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    });
  });

  it("plays a Gold gear token exhausted when you play a card from face down", () => {
    const game = makeGame(
      { p1: { base: [broker.id], hand: [HIDDEN_DUMMY.id], mainDeck: [] } },
      defs,
    );
    expect(namedIn(game, "p1", "base", broker.id)).toHaveLength(1);
    const handCard = game.state.players.p1.hand[0]!;
    const facedown = hideCard(game, "p1", handCard);
    game.apply({ type: "playCard", seat: "p1", cardId: facedown });
    playOut(game);
    const gold = goldTokens(game, "p1");
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]!.exhausted).toBe(true);
    expect(game.defs[game.state.cards[gold[0]!]!.defId]!.type).toBe("gear");
  });

  it("does not trigger when a card is played from hand", () => {
    const game = makeGame({ p1: { base: [broker.id], hand: [poro.id], mainDeck: [] } }, defs);
    setPool(game, 1);
    game.play(poro.id);
    resolveAll(game);
    expect(goldTokens(game, "p1")).toHaveLength(0);
  });
});
