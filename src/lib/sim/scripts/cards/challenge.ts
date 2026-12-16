import type { CardScript } from "../schema";

/**
 * "[Action]. Choose a friendly unit and an enemy unit. They deal damage equal
 * to their Mights to each other."
 */
export const CHALLENGE: CardScript = {
  name: "Challenge",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "friendly",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      {
        kind: "deal",
        target: { bound: "enemy" },
        amount: { mightOf: { bound: "friendly" } },
      },
      {
        kind: "deal",
        target: { bound: "friendly" },
        amount: { mightOf: { bound: "enemy" } },
      },
    ],
  },
};
