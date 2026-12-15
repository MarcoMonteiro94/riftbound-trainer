import type { CardScript } from "../schema";

/**
 * "[Hunt]. [Level 6][>] When you play me, draw 1. (While you have 6+ XP, get
 * the effect.)"
 */
export const WUJU_APPRENTICE: CardScript = {
  name: "Wuju Apprentice",
  abilities: [],
  keywords: [
    { id: "hunt" },
    {
      id: "level",
      value: 6,
      ability: {
        id: "level6OnPlayDraw",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "draw", amount: 1 },
      },
    },
  ],
};
