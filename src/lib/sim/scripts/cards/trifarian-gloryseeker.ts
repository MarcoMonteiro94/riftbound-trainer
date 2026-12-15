import type { CardScript } from "../schema";

/** "[Legion] — When you play me, buff me." */
export const TRIFARIAN_GLORYSEEKER: CardScript = {
  name: "Trifarian Gloryseeker",
  abilities: [],
  keywords: [
    {
      id: "legion",
      ability: {
        id: "legionBuff",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "buff", target: "self" },
      },
    },
  ],
};
