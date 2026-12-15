import type { CardScript } from "../schema";

/**
 * "[Reaction]. As you play this, you may spend a buff as an additional cost. If you do, ignore
 * this spell's cost. Give a unit +3 Might this turn."
 */
export const CALL_TO_GLORY: CardScript = {
  name: "Call to Glory",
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
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      {
        kind: "giveMight",
        target: { bound: "target" },
        amount: 3,
        duration: "thisTurn",
      },
    ],
  },
};
