import type { CardScript } from "../schema";

/**
 * "[Action]. Choose a unit at a battlefield. If it has 3 Might or less, banish
 * it. Otherwise, return it to its owner's hand."
 */
export const WIND_AND_GHOSTS: CardScript = {
  name: "Wind and Ghosts",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { in: { bound: "unit" }, might: { op: "lte", value: 3 } },
          compare: { op: "gte", value: 1 },
        },
        then: { kind: "banish", target: { bound: "unit" } },
        else: { kind: "returnToHand", target: { bound: "unit" } },
      },
    ],
  },
};
