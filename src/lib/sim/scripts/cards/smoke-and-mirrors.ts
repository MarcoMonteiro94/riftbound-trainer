import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. Choose a unit you control and another unit you control
 * at a different location. If at least one of them has [Temporary], move each
 * to the other's location. Draw 1."
 */
export const SMOKE_AND_MIRRORS: CardScript = {
  name: "Smoke and Mirrors",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "first",
      },
      {
        kind: "choose",
        filter: {
          type: "unit",
          controller: "friendly",
          not: { atLocationOf: { bound: "first" } },
        },
        count: { exact: 1 },
        bind: "second",
      },
      {
        kind: "if",
        condition: {
          kind: "any",
          conditions: [
            {
              kind: "count",
              filter: { in: { bound: "first" }, keyword: "temporary" },
              compare: { op: "gte", value: 1 },
            },
            {
              kind: "count",
              filter: { in: { bound: "second" }, keyword: "temporary" },
              compare: { op: "gte", value: 1 },
            },
          ],
        },
        then: {
          kind: "sequence",
          steps: [
            {
              kind: "move",
              units: { bound: "first" },
              to: { locationOf: { bound: "second" } },
              bindFrom: "firstOrigin",
            },
            {
              kind: "move",
              units: { bound: "second" },
              to: { boundLocation: "firstOrigin" },
            },
          ],
        },
      },
      { kind: "draw", amount: 1 },
    ],
  },
};
