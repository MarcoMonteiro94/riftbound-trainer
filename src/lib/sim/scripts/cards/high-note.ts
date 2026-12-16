import type { CardScript } from "../schema";

/**
 * "[Reaction]. Give a unit -:rb_might: this turn equal to the number of
 * exhausted units you control."
 */
export const HIGH_NOTE: CardScript = {
  name: "High Note",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      {
        kind: "giveMight",
        target: { bound: "unit" },
        amount: {
          negate: { countOf: { type: "unit", controller: "friendly", exhausted: true } },
        },
        duration: "thisTurn",
      },
    ],
  },
};
