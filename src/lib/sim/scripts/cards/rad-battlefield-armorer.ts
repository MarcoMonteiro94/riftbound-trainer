import type { CardScript } from "../schema";

/**
 * "When a friendly gear at a battlefield dies, you may pay [1] to return it
 * to its owner's hand."
 */
export const BATTLEFIELD_ARMORER: CardScript = {
  name: "Battlefield Armorer",
  abilities: [
    {
      id: "onFriendlyGearDiesReturn",
      kind: "triggered",
      optional: true,
      cost: { energy: 1 },
      trigger: {
        event: "unitKilled",
        filter: { type: "gear", controller: "friendly", location: "battlefield" },
      },
      effect: { kind: "returnToHand", target: { bound: "it" } },
    },
  ],
};
