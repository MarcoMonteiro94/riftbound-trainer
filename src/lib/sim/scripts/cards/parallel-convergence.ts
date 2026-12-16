import type { CardScript } from "../schema";

/**
 * "As an additional cost to play this, return a friendly unit to its owner's
 * hand. Deal 5 to a unit at a battlefield."
 */
export const PARALLEL_CONVERGENCE: CardScript = {
  name: "Parallel Convergence",
  abilities: [],
  additionalCosts: [
    {
      id: "return",
      cost: { returnToHand: { filter: { type: "unit", controller: "friendly" } } },
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 5 },
    ],
  },
};
