import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a friendly unit at a battlefield. Counter an enemy spell
 * or ability that chooses it and no other friendly unit."
 */
export const REPULSE: CardScript = {
  name: "Repulse",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly", location: "battlefield" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "choose",
        filter: {
          type: ["spell", "ability"],
          controller: "enemy",
          chosen: { type: "unit", controller: "friendly", in: { bound: "unit" } },
          not: {
            chosen: {
              type: "unit",
              controller: "friendly",
              not: { in: { bound: "unit" } },
            },
          },
        },
        count: { exact: 1 },
        bind: "item",
      },
      { kind: "counter", target: { bound: "item" } },
    ],
  },
};
