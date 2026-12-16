import type { CardScript } from "../schema";

/**
 * "I cost [1] less for each exhausted unit you control. [Tank]."
 */
export const PARTY_CRASHER: CardScript = {
  name: "Party Crasher",
  abilities: [
    {
      id: "costLessPerExhausted",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: {
              amount: { countOf: { type: "unit", controller: "friendly", exhausted: true } },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "tank" }],
};
