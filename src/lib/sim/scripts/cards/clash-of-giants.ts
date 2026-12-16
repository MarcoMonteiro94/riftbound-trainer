import type { CardScript } from "../schema";

/**
 * "Choose two units. They deal damage equal to their Mights to each other."
 */
export const CLASH_OF_GIANTS: CardScript = {
  name: "Clash of Giants",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "first",
      },
      {
        kind: "choose",
        filter: { type: "unit", not: { in: { bound: "first" } } },
        count: { exact: 1 },
        bind: "second",
      },
      {
        kind: "deal",
        target: { bound: "second" },
        amount: { mightOf: { bound: "first" } },
      },
      {
        kind: "deal",
        target: { bound: "first" },
        amount: { mightOf: { bound: "second" } },
      },
    ],
  },
};
