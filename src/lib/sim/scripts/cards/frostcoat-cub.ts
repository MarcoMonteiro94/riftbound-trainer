import type { CardScript } from "../schema";

/**
 * "You may pay [mind] as an additional cost to play me.
 * When you play me, if you paid the additional cost, give a unit -2 Might this turn."
 */
export const FROSTCOAT_CUB: CardScript = {
  name: "Frostcoat Cub",
  abilities: [
    {
      id: "onPlayGiveMightIfPaid",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "mind" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "giveMight", target: { bound: "unit" }, amount: -2, duration: "thisTurn" },
        ],
      },
    },
  ],
  additionalCosts: [{ id: "mind", optional: true, cost: { power: ["mind"] } }],
};
