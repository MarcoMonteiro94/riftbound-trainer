import type { CardScript } from "../schema";

/**
 * "When you play me, give your other units +2 Might this turn.
 * As I'm revealed from your deck, [Add] [2]."
 */
export const UNDERTITAN: CardScript = {
  name: "Undertitan",
  abilities: [
    {
      id: "onPlayBuffOthers",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "giveMight",
        target: { type: "unit", controller: "friendly", self: false },
        amount: 2,
        duration: "thisTurn",
      },
    },
    {
      id: "addOnReveal",
      kind: "replacement",
      event: "reveal",
      mode: "as",
      filter: { self: true, from: "mainDeck" },
      replaceWith: [{ kind: "add", energy: 2 }],
    },
  ],
};
