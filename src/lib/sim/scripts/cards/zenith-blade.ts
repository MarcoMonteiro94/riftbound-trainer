import type { CardScript } from "../schema";

/**
 * "[Action]. Stun an enemy unit at a battlefield. You may move a friendly unit
 * to that enemy unit's battlefield."
 */
export const ZENITH_BLADE: CardScript = {
  name: "Zenith Blade",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "stun", target: { bound: "enemy" } },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { type: "unit", controller: "friendly" },
          compare: { op: "gte", value: 1 },
        },
        then: {
          kind: "may",
          step: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "friendly" },
                count: { exact: 1 },
                bind: "unit",
                condition: {
                  kind: "count",
                  filter: { type: "unit", controller: "friendly" },
                  compare: { op: "gte", value: 1 },
                },
              },
              {
                kind: "move",
                units: { bound: "unit" },
                to: { locationOf: { bound: "enemy" } },
              },
            ],
          },
        },
      },
    ],
  },
};
