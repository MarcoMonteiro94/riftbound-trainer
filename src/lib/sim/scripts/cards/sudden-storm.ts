import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. Deal 2 to a unit at a battlefield. If it's attacking,
 * deal 4 to it instead."
 */
export const SUDDEN_STORM: CardScript = {
  name: "Sudden Storm",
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
              filter: { type: "unit", in: { bound: "target" }, attacking: true },
              compare: { op: "eq", value: 1 },
            },
          ],
        },
        then: { kind: "deal", target: { bound: "target" }, amount: 4 },
        else: { kind: "deal", target: { bound: "target" }, amount: 2 },
      },
    ],
  },
  keywords: [{ id: "hidden" }],
};
