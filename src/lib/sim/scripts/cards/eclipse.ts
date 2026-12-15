import type { CardScript } from "../schema";

/**
 * "[Reaction]. Give a unit -4 :rb_might: this turn. [Predict]."
 */
export const ECLIPSE: CardScript = {
  name: "Eclipse",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "giveMight", target: { bound: "target" }, amount: -4, duration: "thisTurn" },
      { kind: "predict", amount: 1 },
    ],
  },
};
