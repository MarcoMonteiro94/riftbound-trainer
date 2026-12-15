import type { CardScript } from "../schema";

/**
 * "[Reaction]. [Predict 5]. Draw 2."
 */
export const CLAIRVOYANCE: CardScript = {
  name: "Clairvoyance",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "predict", amount: 5 },
      { kind: "draw", amount: 2 },
    ],
  },
};
