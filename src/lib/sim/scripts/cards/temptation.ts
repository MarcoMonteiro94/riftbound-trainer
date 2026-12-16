import type { CardScript } from "../schema";

/**
 * "[Repeat] [2]. Move an enemy unit to a location where there's a unit with
 * the same controller."
 */
export const TEMPTATION: CardScript = {
  name: "Temptation",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      {
        kind: "choose",
        filter: {
          type: "unit",
          controller: "enemy",
          not: { atLocationOf: { bound: "enemy" } },
        },
        count: { exact: 1 },
        when: "resolution",
        bind: "destinationUnit",
      },
      {
        kind: "move",
        units: { bound: "enemy" },
        to: { locationOf: { bound: "destinationUnit" } },
      },
    ],
  },
};
