import type { CardScript } from "../schema";

/**
 * "You may pay [order] as an additional cost to play me. When you play me, if
 * you paid the additional cost, Stun an enemy unit at a battlefield."
 */
export const MASA_CRASHING_THUNDER: CardScript = {
  name: "Masa, Crashing Thunder",
  abilities: [
    {
      id: "onPlayPaidStunEnemyAtBattlefield",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "ifYouDid",
        additional: "power",
        then: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              condition: { kind: "paidAdditional", id: "power" },
              filter: { type: "unit", controller: "enemy", location: "battlefield" },
              count: { exact: 1 },
              bind: "enemy",
            },
            { kind: "stun", target: { bound: "enemy" } },
          ],
        },
      },
    },
  ],
  additionalCosts: [{ id: "power", optional: true, cost: { power: ["order"] } }],
};
