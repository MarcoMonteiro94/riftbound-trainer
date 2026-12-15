import type { CardScript } from "../schema";

/** "[Accelerate]. [Ganking]. When I move, gain 1 XP." */
export const NILAH_JOYFUL_ASCETIC: CardScript = {
  name: "Nilah - Joyful Ascetic",
  abilities: [
    {
      id: "onMoveGainXp",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "gainXp", amount: 1 },
    },
  ],
  keywords: [{ id: "accelerate" }, { id: "ganking" }],
};
