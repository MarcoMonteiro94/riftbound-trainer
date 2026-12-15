import type { CardScript } from "../schema";

/** "I cost [1] less for each gear you control. [Deflect]" */
export const PLAZA_GUARDIAN: CardScript = {
  name: "Plaza Guardian",
  abilities: [
    {
      id: "costLessPerGear",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: { amount: { countOf: { type: "gear", controller: "friendly" } } },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deflect" }],
};
