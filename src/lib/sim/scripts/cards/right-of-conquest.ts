import type { CardScript } from "../schema";

/**
 * "Draw 1, then draw 1 for each battlefield you or allies control."
 */
export const RIGHT_OF_CONQUEST: CardScript = {
  name: "Right of Conquest",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "draw", amount: 1 },
      { kind: "draw", amount: { countOf: { type: "battlefield", controller: "friendly" } } },
    ],
  },
};
