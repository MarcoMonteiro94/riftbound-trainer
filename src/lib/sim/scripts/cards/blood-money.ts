import type { CardScript } from "../schema";

/**
 * "[Action]. Kill a unit at a battlefield with 2 Might or less. If it was an
 * enemy unit, play a Gold gear token exhausted. If it was a friendly unit,
 * play two Gold gear tokens exhausted."
 */
export const BLOOD_MONEY: CardScript = {
  name: "Blood Money",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: {
          type: "unit",
          location: "battlefield",
          might: { op: "lte", value: 2 },
        },
        count: { exact: 1 },
        bind: "target",
      },
      {
        kind: "if",
        condition: {
          kind: "all",
          conditions: [
            { kind: "bound", bound: "target" },
            {
              kind: "count",
              filter: { in: { bound: "target" }, controller: "enemy" },
              compare: { op: "eq", value: 1 },
            },
          ],
        },
        then: {
          kind: "sequence",
          steps: [
            { kind: "kill", target: { bound: "target" } },
            { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
          ],
        },
        else: {
          kind: "if",
          condition: { kind: "bound", bound: "target" },
          then: {
            kind: "sequence",
            steps: [
              { kind: "kill", target: { bound: "target" } },
              { kind: "playToken", token: "Gold", count: 2, location: "base", exhausted: true },
            ],
          },
        },
      },
    ],
  },
};
