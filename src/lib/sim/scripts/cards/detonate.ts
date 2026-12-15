import type { CardScript } from "../schema";

/**
 * "Kill a gear. Its controller draws 2." The controller is read at resolution;
 * an invalid target does nothing.
 */
export const DETONATE: CardScript = {
  name: "Detonate",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
      {
        kind: "if",
        condition: {
          kind: "all",
          conditions: [
            { kind: "bound", bound: "gear" },
            {
              kind: "count",
              filter: { in: { bound: "gear" }, controller: "enemy" },
              compare: { op: "eq", value: 1 },
            },
          ],
        },
        then: {
          kind: "sequence",
          steps: [
            { kind: "kill", target: { bound: "gear" } },
            { kind: "draw", who: "opponent", amount: 2 },
          ],
        },
        else: {
          kind: "if",
          condition: { kind: "bound", bound: "gear" },
          then: {
            kind: "sequence",
            steps: [
              { kind: "kill", target: { bound: "gear" } },
              { kind: "draw", amount: 2 },
            ],
          },
        },
      },
    ],
  },
};
