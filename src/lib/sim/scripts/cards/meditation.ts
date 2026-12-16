import type { CardScript } from "../schema";

/**
 * "[Reaction]. As an additional cost to play this, you may exhaust a friendly unit. If you do,
 * draw 2. Otherwise, draw 1."
 */
export const MEDITATION: CardScript = {
  name: "Meditation",
  abilities: [],
  additionalCosts: [
    {
      id: "exhaust",
      optional: true,
      cost: { exhaust: { filter: { type: "unit", controller: "friendly" } } },
    },
  ],
  effect: {
    kind: "ifYouDid",
    additional: "exhaust",
    then: { kind: "draw", amount: 2 },
    else: { kind: "draw", amount: 1 },
  },
};
