import type { CardScript } from "../schema";

/**
 * "[Action]. Look at the top 3 cards of your Main Deck. Put 1 into your hand
 * and recycle the rest."
 */
export const STACKED_DECK: CardScript = {
  name: "Stacked Deck",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "look", amount: 3, bind: "looked" },
      {
        kind: "chooseFromLooked",
        from: { bound: "looked" },
        count: { exact: 1 },
        bind: "chosen",
      },
      { kind: "moveLooked", target: { bound: "chosen" }, to: "hand" },
      { kind: "recycle", target: { bound: "looked" } },
    ],
  },
};
