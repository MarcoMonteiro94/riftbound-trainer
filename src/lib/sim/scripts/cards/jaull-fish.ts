import type { CardScript } from "../schema";

/**
 * "[Accelerate]. I cost :rb_energy_2: less for each of your [Mighty] units."
 */
export const JAULL_FISH: CardScript = {
  name: "Jaull-Fish",
  keywords: [{ id: "accelerate" }],
  abilities: [
    {
      id: "costLessPerMightyUnit",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: {
              component: "energy",
              amount: {
                multiply: {
                  factor: 2,
                  amount: { countOf: { type: "unit", controller: "friendly", mighty: true } },
                },
              },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
