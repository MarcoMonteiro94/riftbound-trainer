import type { CardScript } from "../schema";

/**
 * "Spells with [Flow] you play from your trash cost :rb_energy_2: less, to a
 * minimum of :rb_energy_1:."
 */
export const STARGAZER: CardScript = {
  name: "Stargazer",
  abilities: [
    {
      id: "flowFromTrashDiscount",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            onlyCards: {
              type: "spell",
              zone: "chain",
              keyword: "flow",
              playedFrom: "trash",
            },
            discount: { amount: 2, min: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
