import type { CardScript } from "../schema";

/**
 * "[Action]. Choose a battlefield and an enemy unit there. Deal 4 to that unit
 * and 1 to each other enemy unit there."
 */
export const CRESCENT_STRIKE: CardScript = {
  name: "Crescent Strike",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "battlefield" }, count: { exact: 1 }, bind: "field" },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", at: { bound: "field" } },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 4 },
      {
        kind: "deal",
        target: {
          type: "unit",
          controller: "enemy",
          at: { bound: "field" },
          not: { in: { bound: "target" } },
        },
        amount: 1,
      },
    ],
  },
};
