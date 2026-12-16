import type { CardScript } from "../schema";

/**
 * "Your Dragons' Energy costs are reduced by :rb_energy_2:, to a minimum of
 * :rb_energy_1:."
 */
export const HERALD_OF_SCALES: CardScript = {
  name: "Herald of Scales",
  abilities: [
    {
      id: "dragonsCostLess",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            onlyCards: { tags: ["Dragon"], controller: "friendly" },
            discount: { component: "energy", amount: 2, min: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
