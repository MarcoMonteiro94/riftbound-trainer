import type { CardScript } from "../schema";

/**
 * "[Shield 5], [Tank]. I cost :rb_energy_2::rb_rune_calm: less for each point
 * you scored from holding this turn."
 */
export const NEEDLESSLY_LARGE_YORDLE: CardScript = {
  name: "Needlessly Large Yordle",
  keywords: [{ id: "shield", value: 5 }, { id: "tank" }],
  abilities: [
    {
      id: "costLessPerPointFromHold",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: {
              component: "energy",
              amount: { multiply: { factor: 2, amount: { heldPointsThisTurn: "you" } } },
            },
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: {
              component: "power",
              amount: { heldPointsThisTurn: "you" },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
