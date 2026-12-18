import type { CardScript } from "../schema";

/**
 * "You may pay [calm] as an additional cost to play me. When you play me, if
 * you paid the additional cost, Stun an enemy unit. When I hold, the next
 * time you play a unit this turn, ready it and Buff it."
 */
export const NAMI_HEADSTRONG: CardScript = {
  name: "Nami - Headstrong",
  abilities: [
    {
      id: "onPlayPaidStunEnemy",
      kind: "triggered",
      printedLine: 1,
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
              filter: { type: "unit", controller: "enemy" },
              count: { exact: 1 },
              bind: "enemy",
            },
            { kind: "stun", target: { bound: "enemy" } },
          ],
        },
      },
    },
    {
      id: "onHoldNextUnitReadyAndBuff",
      kind: "triggered",
      printedLine: 2,
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true },
          ability: {
            id: "nextUnitReadyAndBuff",
            kind: "triggered",
            trigger: { event: "cardPlayed", filter: { type: "unit", controller: "friendly" } },
            effect: {
              kind: "sequence",
              steps: [
                { kind: "ready", target: { bound: "it" } },
                { kind: "buff", target: { bound: "it" } },
              ],
            },
          },
        },
      },
    },
  ],
  additionalCosts: [{ id: "power", optional: true, cost: { power: ["calm"] } }],
};
