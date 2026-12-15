import type { CardScript } from "../schema";

/** "[Legion] — When you play me, play two 1 Might Recruit unit tokens here." */
export const VANGUARD_CAPTAIN: CardScript = {
  name: "Vanguard Captain",
  abilities: [],
  keywords: [
    {
      id: "legion",
      ability: {
        id: "legionRecruit",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "playToken", token: "Recruit", count: 2, location: "here" },
      },
    },
  ],
};
