import type { CardScript } from "../schema";

/**
 * "[Reaction]. Give a friendly unit at a battlefield +2 Might this turn for
 * each enemy unit there."
 */
export const AGAINST_THE_ODDS: CardScript = {
  name: "Against the Odds",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly", location: "battlefield" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "repeat",
        times: {
          countOf: {
            type: "unit",
            controller: "enemy",
            atLocationOf: { bound: "unit" },
          },
        },
        step: {
          kind: "giveMight",
          target: { bound: "unit" },
          amount: 2,
          duration: "thisTurn",
        },
      },
    ],
  },
};
