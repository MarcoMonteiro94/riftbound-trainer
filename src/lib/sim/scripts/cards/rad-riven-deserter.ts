import type { CardScript } from "../schema";

/**
 * "When another friendly unit becomes exhausted, give me +1 Might this turn.
 * Exhaust a friendly unit: Ready a unit. Use this ability only once per turn."
 */
export const RIVEN_DESERTER: CardScript = {
  name: "Riven - Deserter",
  abilities: [
    {
      id: "onOtherFriendlyExhausted",
      kind: "triggered",
      trigger: {
        event: "exhausted",
        filter: { type: "unit", controller: "friendly", self: false },
      },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
    {
      id: "exhaustUnitReadyUnit",
      kind: "activated",
      limit: { per: "turn", times: 1 },
      cost: { exhaust: { count: 1, filter: { type: "unit", controller: "friendly" } } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "ready", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
