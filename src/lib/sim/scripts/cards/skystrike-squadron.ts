import type { CardScript } from "../schema";

/**
 * "You may return a friendly gear to its owner's hand as an additional cost to
 * play me. If you do, I cost [2] less. [Deflect]."
 */
export const SKYSTRIKE_SQUADRON: CardScript = {
  name: "Skystrike Squadron",
  abilities: [],
  keywords: [{ id: "deflect" }],
  additionalCosts: [
    {
      id: "gear",
      optional: true,
      cost: { returnToHand: { filter: { type: "gear", controller: "friendly" } } },
      paid: [{ discount: { amount: 2 } }],
    },
  ],
};
