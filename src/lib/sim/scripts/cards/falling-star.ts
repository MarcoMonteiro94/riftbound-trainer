import type { CardScript } from "../schema";

/** "Deal 3 to a unit. Deal 3 to a unit." Two separate choices (they may name the same unit). */
export const FALLING_STAR: CardScript = {
  name: "Falling Star",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "first" },
      { kind: "deal", target: { bound: "first" }, amount: 3 },
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "second" },
      { kind: "deal", target: { bound: "second" }, amount: 3 },
    ],
  },
};
