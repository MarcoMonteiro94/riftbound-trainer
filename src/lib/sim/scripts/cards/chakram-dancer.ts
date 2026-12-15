import type { CardScript } from "../schema";

/**
 * "[Ambush]. When you play me, give your other units here [Shield] this turn."
 */
export const CHAKRAM_DANCER: CardScript = {
  name: "Chakram Dancer",
  abilities: [
    {
      id: "onPlayShieldOthersHere",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "grantKeyword",
        target: {
          type: "unit",
          controller: "friendly",
          location: "here",
          not: { self: true },
        },
        keyword: "shield",
        duration: "thisTurn",
      },
    },
  ],
  keywords: [{ id: "ambush" }],
};
