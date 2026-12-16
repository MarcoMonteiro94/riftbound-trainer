import type { CardScript } from "../schema";

/**
 * "[Action]. [Repeat] [3]. Choose a friendly unit anywhere and an enemy unit
 * at a battlefield. They deal damage equal to their Mights to each other."
 */
export const MARCHING_ORDERS: CardScript = {
  name: "Marching Orders",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 3 } }],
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
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "deal", target: { bound: "enemy" }, amount: { mightOf: { bound: "friendly" } } },
      { kind: "deal", target: { bound: "friendly" }, amount: { mightOf: { bound: "enemy" } } },
    ],
  },
};
