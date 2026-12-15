import type { CardScript } from "../schema";

/** "When I hold, you score 1 point." */
export const AHRI_ALLURING: CardScript = {
  name: "Ahri - Alluring",
  abilities: [
    {
      id: "onHoldScore",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
};
