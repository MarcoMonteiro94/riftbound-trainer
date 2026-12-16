import type { CardScript } from "../schema";

/** "As an additional cost to play me, return a friendly gear to its owner's hand." */
export const LEGION_QUARTERMASTER: CardScript = {
  name: "Legion Quartermaster",
  abilities: [],
  additionalCosts: [
    {
      id: "gear",
      cost: { returnToHand: { filter: { type: "gear", controller: "friendly" } } },
    },
  ],
};
