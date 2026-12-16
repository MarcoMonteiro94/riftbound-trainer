import type { CardScript } from "../schema";

/** "Deal 10 to a unit. Draw 2." */
export const SUPERNOVA: CardScript = {
  name: "Supernova",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "deal", target: { bound: "unit" }, amount: 10 },
      { kind: "draw", amount: 2 },
    ],
  },
};
