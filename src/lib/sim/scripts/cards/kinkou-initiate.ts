import type { CardScript } from "../schema";

/**
 * "When you play me, draw 1 if your other units have total Might 5 or more."
 * The total comes from the units matching the filter, read through the layers.
 */
export const KINKOU_INITIATE: CardScript = {
  name: "Kinkou Initiate",
  abilities: [
    {
      id: "onPlayDrawIfTotalMight",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "sumMight",
          filter: { type: "unit", controller: "friendly", self: false },
          compare: { op: "gte", value: 5 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
