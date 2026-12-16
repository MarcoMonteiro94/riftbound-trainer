import type { CardScript } from "../schema";

/** "When I hold, if there is exactly one other unit you control here, draw 1." */
export const SHEN_SCOURGE_OF_SHADOWS: CardScript = {
  name: "Shen - Scourge of Shadows",
  abilities: [
    {
      id: "onHoldDrawWithOneOtherUnit",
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
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
