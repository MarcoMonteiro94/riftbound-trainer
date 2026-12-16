import type { CardScript } from "../schema";

/**
 * "[Action]. As you play this, you may spend a buff as an additional cost. If you do, ignore
 * this spell's cost. Ready a unit."
 */
export const WALLOP: CardScript = {
  name: "Wallop",
  abilities: [],
  additionalCosts: [
    {
      id: "buff",
      optional: true,
      cost: { spendBuff: { filter: { type: "unit", controller: "friendly" } } },
      paid: [{ ignore: { all: true } }],
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "ready", target: { bound: "unit" } },
    ],
  },
};
