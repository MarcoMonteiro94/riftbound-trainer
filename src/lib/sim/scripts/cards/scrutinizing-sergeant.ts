import type { CardScript } from "../schema";

/** "When you play me, gain 1 XP for each friendly unit." */
export const SCRUTINIZING_SERGEANT: CardScript = {
  name: "Scrutinizing Sergeant",
  abilities: [
    {
      id: "onPlayGainXpPerFriendlyUnit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "gainXp",
        amount: { countOf: { type: "unit", controller: "friendly" } },
      },
    },
  ],
};
