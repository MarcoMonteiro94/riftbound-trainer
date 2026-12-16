import type { CardScript } from "../schema";

/** "When you play me, [Predict 2]. [Disarm 2]." */
export const MYSTERIOUS_CHRONOMANCER: CardScript = {
  name: "Mysterious Chronomancer",
  abilities: [
    {
      id: "onPlayPredictTwo",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "predict", amount: 2 },
    },
  ],
  keywords: [{ id: "disarm", value: 2 }],
};
