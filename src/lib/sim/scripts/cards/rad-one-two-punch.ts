import type { CardScript } from "../schema";

/** "[Action]. [Buff] a friendly unit and [Stun] an enemy unit." */
export const ONE_TWO_PUNCH: CardScript = {
  name: "One-Two Punch",
  abilities: [],
  keywords: [{ id: "action" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "friendly",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "buff", target: { bound: "friendly" } },
      { kind: "stun", target: { bound: "enemy" } },
    ],
  },
};
