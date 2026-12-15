import type { CardScript } from "../schema";

/** "[Deathknell][>] [Predict 2]." */
export const DRAMATIC_VISIONARY: CardScript = {
  name: "Dramatic Visionary",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellPredictTwo",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "predict", amount: 2 },
      },
    },
  ],
};
