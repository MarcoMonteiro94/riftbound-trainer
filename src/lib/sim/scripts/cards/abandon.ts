import type { CardScript } from "../schema";

/**
 * "[Reaction]. Counter a spell. Return it to its owner's hand instead of
 * putting it in their trash. [Predict]."
 */
export const ABANDON: CardScript = {
  name: "Abandon",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
      { kind: "counter", target: { bound: "spell" }, destination: "hand" },
      { kind: "predict", amount: 1 },
    ],
  },
};
