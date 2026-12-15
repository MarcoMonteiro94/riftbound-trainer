import type { CardScript } from "../schema";

/** "I cost [1] less for each card in your trash." */
export const RHASA_THE_SUNDERER: CardScript = {
  name: "Rhasa the Sunderer",
  abilities: [
    {
      id: "costLessPerTrashCard",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: { amount: { countOf: { zone: "trash", controller: "friendly" } } },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
