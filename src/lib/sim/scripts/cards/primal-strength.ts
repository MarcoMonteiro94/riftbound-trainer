import type { CardScript } from "../schema";

/** "[Action]. Give a unit +7 :rb_might: this turn." */
export const PRIMAL_STRENGTH: CardScript = {
  name: "Primal Strength",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "giveMight", target: { bound: "target" }, amount: 7, duration: "thisTurn" },
    ],
  },
};
