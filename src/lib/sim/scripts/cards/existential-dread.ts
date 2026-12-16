import type { CardScript } from "../schema";

/**
 * "[Action]. [Repeat] [2]. [Stun] an attacking enemy unit. If it's already
 * stunned, return it to its owner's hand instead."
 */
export const EXISTENTIAL_DREAD: CardScript = {
  name: "Existential Dread",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", attacking: true },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { in: { bound: "unit" }, stunned: true },
          compare: { op: "eq", value: 1 },
        },
        then: { kind: "returnToHand", target: { bound: "unit" } },
        else: { kind: "stun", target: { bound: "unit" } },
      },
    ],
  },
};
