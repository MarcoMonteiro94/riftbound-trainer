import type { CardScript } from "../schema";

/** "[Action]. You may kill a gear. Draw 1." */
export const SALVAGE: CardScript = {
  name: "Salvage",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "gear" },
              count: { exact: 1 },
              bind: "gear",
            },
            { kind: "kill", target: { bound: "gear" } },
          ],
        },
      },
      { kind: "draw", amount: 1 },
    ],
  },
};
