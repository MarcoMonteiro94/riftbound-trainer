import type { CardScript } from "../schema";

/**
 * "Reveal the top 2 cards of your Main Deck. You may play one of them,
 * reducing its cost by [2]. Draw any you did not play this way."
 */
export const VOID_RUSH: CardScript = {
  name: "Void Rush",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "reveal", amount: 2, bind: "revealed" },
      {
        kind: "may",
        step: {
          kind: "playCardFrom",
          from: "mainDeck",
          filter: { in: { bound: "revealed" } },
          cost: { discount: { component: "energy", amount: 2 } },
        },
      },
      { kind: "moveLooked", target: { bound: "revealed" }, to: "hand" },
    ],
  },
};
