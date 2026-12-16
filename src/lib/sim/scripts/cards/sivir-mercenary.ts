import type { CardScript } from "../schema";

/**
 * "[Accelerate]. If you've spent at least [rainbow][rainbow] this turn, I
 * have +2 Might and [Ganking]."
 */
export const SIVIR_MERCENARY: CardScript = {
  name: "Sivir - Mercenary",
  abilities: [
    {
      id: "spentTwoPowerBonus",
      kind: "passive",
      condition: {
        kind: "spentAtLeast",
        whose: "you",
        resource: "power",
        compare: { op: "gte", value: 2 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "ganking" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "accelerate" }],
};
