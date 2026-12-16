import type { CardScript } from "../schema";

/**
 * "While there's a friendly gear with [Deploy] at my battlefield, I have +1
 * :rb_might:."
 */
export const OVERLOADED_TRAVELER: CardScript = {
  name: "Overloaded Traveler",
  abilities: [
    {
      id: "plusOneWithDeployGearHere",
      kind: "passive",
      condition: {
        kind: "all",
        conditions: [
          { kind: "source", filter: { location: "battlefield" } },
          {
            kind: "countAtLocation",
            filter: { type: "gear", controller: "friendly", keyword: "deploy" },
            compare: { op: "gte", value: 1 },
          },
        ],
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
