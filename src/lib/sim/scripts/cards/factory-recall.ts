import type { CardScript } from "../schema";

/** "[Action]. Return a gear to its owner's hand." */
export const FACTORY_RECALL: CardScript = {
  name: "Factory Recall",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
      { kind: "returnToHand", target: { bound: "gear" } },
    ],
  },
};
