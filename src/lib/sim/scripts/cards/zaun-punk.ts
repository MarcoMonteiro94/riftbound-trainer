import type { CardScript } from "../schema";

/**
 * "You may kill a friendly gear as an additional cost to play me.
 * When you play me, if you paid the additional cost, kill a gear."
 */
export const ZAUN_PUNK: CardScript = {
  name: "Zaun Punk",
  abilities: [
    {
      id: "onPlayKillGearIfPaid",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "gear" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "gear" },
            count: { exact: 1 },
            bind: "gear",
          },
          { kind: "kill", target: { bound: "gear" } },
        ],
      },
    },
  ],
  additionalCosts: [
    {
      id: "gear",
      optional: true,
      cost: { kill: { filter: { type: "gear", controller: "friendly" } } },
    },
  ],
};
