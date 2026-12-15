import type { CardScript } from "../schema";

/** "[Action]. Deal 8 to a unit." */
export const FINAL_SPARK: CardScript = {
  name: "Final Spark",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "deal", target: { bound: "unit" }, amount: 8 },
    ],
  },
};
