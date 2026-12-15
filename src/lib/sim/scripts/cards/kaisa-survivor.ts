import type { CardScript } from "../schema";

/** "[Accelerate]. When I conquer, draw 1." */
export const KAISA_SURVIVOR: CardScript = {
  name: "Kai'Sa - Survivor",
  abilities: [
    {
      id: "onConquerDraw",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
