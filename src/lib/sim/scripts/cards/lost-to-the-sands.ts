import type { CardScript } from "../schema";

/**
 * "[Action]. Choose one — • Deal 4 to a unit at a battlefield. • Kill a gear."
 */
export const LOST_TO_THE_SANDS: CardScript = {
  name: "Lost to the Sands",
  abilities: [],
  keywords: [{ id: "action" }],
  effect: {
    kind: "chooseMode",
    count: 1,
    modes: [
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "deal", target: { bound: "unit" }, amount: 4 },
        ],
      },
      {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
          { kind: "kill", target: { bound: "gear" } },
        ],
      },
    ],
  },
};
