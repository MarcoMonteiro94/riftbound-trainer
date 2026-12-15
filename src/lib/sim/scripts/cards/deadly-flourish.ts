import type { CardScript } from "../schema";

/**
 * "Deal 3 to an enemy unit. When it dies this turn, play a Gold gear token
 * exhausted."
 */
export const DEADLY_FLOURISH: CardScript = {
  name: "Deadly Flourish",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 3 },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true },
          ability: {
            id: "whenItDiesPlayGold",
            kind: "triggered",
            trigger: { event: "unitKilled", filter: { in: { bound: "target" } } },
            effect: {
              kind: "playToken",
              token: "Gold",
              count: 1,
              location: "base",
              exhausted: true,
            },
          },
        },
      },
    ],
  },
};
