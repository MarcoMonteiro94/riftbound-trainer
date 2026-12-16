import type { CardScript } from "../schema";

/**
 * "If you've spent [4] or more Energy to play a spell this turn, I have +4
 * Might."
 */
export const PREPARED_NEOPHYTE: CardScript = {
  name: "Prepared Neophyte",
  abilities: [
    {
      id: "spentFourOnSpellBonus",
      kind: "passive",
      condition: {
        kind: "spentAtLeast",
        whose: "you",
        resource: "energy",
        on: "spell",
        compare: { op: "gte", value: 4 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 4 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
