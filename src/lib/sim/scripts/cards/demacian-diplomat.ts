import type { CardScript } from "../schema";

/** "When you play me, gain 1 XP." */
export const DEMACIAN_DIPLOMAT: CardScript = {
  name: "Demacian Diplomat",
  abilities: [
    {
      id: "onPlayGainXp",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "gainXp", amount: 1 },
    },
  ],
};
