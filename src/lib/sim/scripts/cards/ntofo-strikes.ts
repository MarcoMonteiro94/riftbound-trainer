import type { CardScript } from "../schema";

/**
 * "[Action]. Give a friendly unit [Shield 2] this turn, then deal damage equal
 * to its [Shield] to an enemy unit."
 */
export const NTOFO_STRIKES: CardScript = {
  name: "Ntofo Strikes",
  abilities: [],
  keywords: [{ id: "action" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "ally",
      },
      {
        kind: "grantKeyword",
        target: { bound: "ally" },
        keyword: "shield",
        value: 2,
        duration: "thisTurn",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      {
        kind: "deal",
        target: { bound: "enemy" },
        amount: { live: { shieldOf: { bound: "ally" } } },
      },
    ],
  },
};
