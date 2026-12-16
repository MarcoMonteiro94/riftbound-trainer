import type { CardScript } from "../schema";

/**
 * "[Reaction]. Draw 1 for each of your [Mighty] units."
 */
export const SHOW_OF_STRENGTH: CardScript = {
  name: "Show of Strength",
  abilities: [],
  effect: {
    kind: "draw",
    amount: { countOf: { type: "unit", controller: "friendly", mighty: true } },
  },
};
