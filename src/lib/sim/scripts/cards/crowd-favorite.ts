import type { CardScript } from "../schema";

/** "[Hunt]. Spend 2 XP: [Buff] me." */
export const CROWD_FAVORITE: CardScript = {
  name: "Crowd Favorite",
  abilities: [
    {
      id: "spendXpBuffSelf",
      kind: "activated",
      cost: { spendXp: 2 },
      effect: { kind: "buff", target: "self" },
    },
  ],
  keywords: [{ id: "hunt" }],
};
