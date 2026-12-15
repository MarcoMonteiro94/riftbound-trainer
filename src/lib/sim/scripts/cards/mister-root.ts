import type { CardScript } from "../schema";

/** "[Accelerate]. When I move to a battlefield, gain 2 XP." */
export const MISTER_ROOT: CardScript = {
  name: "Mister Root",
  abilities: [
    {
      id: "onMoveGainXp",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: { kind: "gainXp", amount: 2 },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
