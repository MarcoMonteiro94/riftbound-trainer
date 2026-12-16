import type { CardScript } from "../schema";

/**
 * "[Shield]. When I hold, if there is exactly one other unit you control here,
 * you score 1 point."
 */
export const SHEN_LEADER_OF_THE_KINKOU_ORDER: CardScript = {
  name: "Shen - Leader of the Kinkou Order",
  abilities: [
    {
      id: "onHoldScoreWithOneOtherUnit",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "hold",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "unit", controller: "friendly", location: "here", self: false },
          compare: { op: "eq", value: 1 },
        },
      },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
  keywords: [{ id: "shield" }],
};
