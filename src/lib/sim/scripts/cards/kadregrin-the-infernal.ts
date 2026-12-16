import type { CardScript } from "../schema";

/** "When you play me, draw 1 for each of your [Mighty] units." */
export const KADREGRIN_THE_INFERNAL: CardScript = {
  name: "Kadregrin the Infernal",
  abilities: [
    {
      id: "onPlayDrawPerMightyUnit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "draw",
        amount: { countOf: { type: "unit", controller: "friendly", mighty: true } },
      },
    },
  ],
};
