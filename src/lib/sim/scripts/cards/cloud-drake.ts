import type { CardScript } from "../schema";

/** "When you play me, draw 1." */
export const CLOUD_DRAKE: CardScript = {
  name: "Cloud Drake",
  abilities: [
    {
      id: "onPlayDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
