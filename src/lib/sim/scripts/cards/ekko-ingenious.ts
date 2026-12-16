import type { CardScript } from "../schema";

/**
 * "As an additional cost to play me, return a friendly unit to its owner's
 * hand. [Ganking]."
 */
export const EKKO_INGENIOUS: CardScript = {
  name: "Ekko - Ingenious",
  abilities: [],
  keywords: [{ id: "ganking" }],
  additionalCosts: [
    {
      id: "return",
      cost: { returnToHand: { filter: { type: "unit", controller: "friendly" } } },
    },
  ],
};
