import type { CardScript } from "../schema";

/**
 * "Choose two –
 * • Deal 2 to a unit.
 * • Play two 1 Might Recruit unit tokens.
 * • Give up to two units each +1 Might this turn.
 * • Look at the top 2 cards of your Main Deck, draw 1 and recycle the other."
 */
export const ENCORE: CardScript = {
  name: "Encore",
  abilities: [],
  effect: {
    kind: "chooseMode",
    count: 2,
    modes: [
      {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "deal", target: { bound: "unit" }, amount: 2 },
        ],
      },
      { kind: "playToken", token: "Recruit", count: 2, location: "chosen" },
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit" },
            count: { upTo: 2 },
            bind: "units",
          },
          { kind: "giveMight", target: { bound: "units" }, amount: 1, duration: "thisTurn" },
        ],
      },
      {
        kind: "sequence",
        steps: [
          { kind: "look", amount: 2, bind: "looked" },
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
    ],
  },
};
