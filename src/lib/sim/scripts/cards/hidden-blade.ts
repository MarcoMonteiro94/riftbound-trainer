import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. Kill a unit at a battlefield. Its controller draws 2."
 * The controller is read at resolution; an invalid target does nothing.
 */
export const HIDDEN_BLADE: CardScript = {
  name: "Hidden Blade",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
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
            { kind: "draw", who: "opponent", amount: 2 },
          ],
        },
        else: {
          kind: "if",
          condition: { kind: "bound", bound: "target" },
          then: {
            kind: "sequence",
            steps: [
              { kind: "kill", target: { bound: "target" } },
              { kind: "draw", amount: 2 },
            ],
          },
        },
      },
    ],
  },
  keywords: [{ id: "hidden" }],
};
