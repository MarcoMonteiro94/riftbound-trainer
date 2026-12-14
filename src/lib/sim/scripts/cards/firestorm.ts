import type { CardScript } from "../schema";

/**
 * "Deal 3 to all enemy units at a battlefield." Has no [Action] or [Reaction]: only on your
 * own turn, outside a Showdown. The battlefield is the one choice; the Deal reads the enemy
 * units there when it resolves.
 */
export const FIRESTORM: CardScript = {
  name: "Firestorm",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "battlefield" }, count: { exact: 1 }, bind: "field" },
      {
        kind: "deal",
        target: { type: "unit", controller: "enemy", at: { bound: "field" } },
        amount: 3,
      },
    ],
  },
};
