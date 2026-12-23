import type { CardScript } from "../schema";

/**
 * "When you play me, draw 1 if your other units have total Might 5 or more."
 * 383.2.a.1: the "if" is not immediately after the trigger condition, so it is
 * part of the effect and checked while resolving. The total comes from the
 * units matching the filter, read through the layers.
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
      },
      effect: {
        kind: "if",
        condition: {
          kind: "sumMight",
          filter: { type: "unit", controller: "friendly", self: false },
          compare: { op: "gte", value: 5 },
        },
        then: { kind: "draw", amount: 1 },
      },
    },
  ],
};
