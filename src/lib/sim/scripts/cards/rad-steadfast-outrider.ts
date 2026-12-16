import type { CardScript } from "../schema";

/**
 * "[Tank]. While there are 2 or more other friendly units and/or gear at my
 * battlefield, I have +2 Might."
 */
export const STEADFAST_OUTRIDER: CardScript = {
  name: "Steadfast Outrider",
  abilities: [
    {
      id: "mightWithTwoOtherHere",
      kind: "passive",
      condition: {
        kind: "count",
        filter: {
          type: ["unit", "gear"],
          controller: "friendly",
          location: "here",
          self: false,
        },
        compare: { op: "gte", value: 2 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "tank" }],
};
