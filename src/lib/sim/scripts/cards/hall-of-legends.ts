import type { CardScript } from "../schema";

/** "When you conquer here, you may pay [1] to ready your legend." */
export const HALL_OF_LEGENDS: CardScript = {
  name: "Hall of Legends",
  abilities: [
    {
      id: "onConquerReadyLegend",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "ready", target: { type: "legend", controller: "friendly" } },
    },
  ],
};
