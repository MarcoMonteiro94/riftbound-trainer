import type { CardScript } from "../schema";

/**
 * "[Shield]. I don't deal combat damage unless there's a friendly gear here."
 */
export const ORIANNA_EXQUISITE: CardScript = {
  name: "Orianna - Exquisite",
  abilities: [
    {
      id: "noCombatDamageWithoutGearHere",
      kind: "passive",
      condition: {
        kind: "not",
        condition: {
          kind: "count",
          filter: { type: "gear", controller: "friendly", location: "here" },
          compare: { op: "gte", value: 1 },
        },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "dealCombatDamage" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "shield" }],
};
