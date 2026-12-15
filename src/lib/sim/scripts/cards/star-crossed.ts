import type { CardScript } from "../schema";

/**
 * "[Reaction]. Return a friendly unit and an enemy unit to their owners' hands."
 */
export const STAR_CROSSED: CardScript = {
  name: "Star-Crossed",
  abilities: [],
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
      { kind: "returnToHand", target: { bound: "friendly" } },
      { kind: "returnToHand", target: { bound: "enemy" } },
    ],
  },
};
