import type { CardScript } from "../schema";

/**
 * "While you control this battlefield, when you play a spell, if you spent
 * [4] or more Energy, [Predict]."
 */
export const FORGOTTEN_LIBRARY: CardScript = {
  name: "Forgotten Library",
  abilities: [
    {
      id: "expensiveSpellPredict",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "spell", paidCost: { op: "gte", value: 4 } },
        condition: {
          kind: "source",
          filter: { type: "battlefield", controller: "friendly" },
        },
      },
      effect: { kind: "predict", amount: 1 },
    },
  ],
};
