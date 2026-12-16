import type { CardScript } from "../schema";

/** "I cost [2] less for each card with my name in your trash." */
export const SHADOWBLADE_LURKER: CardScript = {
  name: "Shadowblade Lurker",
  abilities: [
    {
      id: "costLessPerNameInTrash",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: {
              amount: { countOf: { zone: "trash", controller: "friendly", sameName: true } },
            },
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: {
              amount: { countOf: { zone: "trash", controller: "friendly", sameName: true } },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
