import type { CardScript } from "../schema";

/**
 * "Each player looks at the top 5 cards of their Main Deck, chooses one, then
 * recycles the rest. Starting with the next player, each player plays those
 * cards, ignoring Energy costs. (They must still pay Power costs.)" The chosen
 * card is put back on top of its owner's deck (a new object) and the rest of
 * the looked cards are recycled, so each player then plays the top card.
 */
export const PROMISING_FUTURE: CardScript = {
  name: "Promising Future",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "eachPlayer",
        order: "turnPlayer",
        step: {
          kind: "sequence",
          steps: [
            { kind: "look", amount: 5, bind: "looked" },
            {
              kind: "chooseFromLooked",
              from: { bound: "looked" },
              count: { exact: 1 },
              bind: "chosen",
            },
            { kind: "moveLooked", target: { bound: "chosen" }, to: "top" },
            { kind: "recycle", target: { bound: "looked" } },
          ],
        },
      },
      {
        kind: "eachPlayer",
        order: "opponent",
        step: {
          kind: "playCardFrom",
          from: "mainDeck",
          cost: { ignore: { energy: true } },
        },
      },
    ],
  },
};
