import type { CardScript } from "../schema";

/**
 * "Choose a friendly unit in your base. Deal damage equal to its Might to all
 * enemy units at a battlefield, then move your unit there."
 */
export const STORMBRINGER: CardScript = {
  name: "Stormbringer",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly", location: "base" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "choose",
        filter: { type: "battlefield" },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "deal",
        target: { type: "unit", controller: "enemy", at: { bound: "field" } },
        amount: { mightOf: { bound: "unit" } },
      },
      { kind: "move", units: { bound: "unit" }, to: { bound: "field" } },
    ],
  },
};
