import type { CardScript } from "../schema";

/**
 * "At the end of your turn, reveal cards from the top of your Main Deck until
 * you reveal a unit. Play it, ignoring its cost, and recycle the rest."
 */
export const DAZZLING_AURORA: CardScript = {
  name: "Dazzling Aurora",
  abilities: [
    {
      id: "endOfTurnRevealPlayUnit",
      kind: "triggered",
      trigger: { event: "stepStarted", step: "ending", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "revealUntil",
            filter: { type: "unit" },
            rest: "recycle",
            bind: "found",
          },
          {
            kind: "playCardFrom",
            from: "mainDeck",
            filter: { type: "unit", in: { bound: "found" } },
            cost: { ignore: { all: true } },
          },
        ],
      },
    },
  ],
};
