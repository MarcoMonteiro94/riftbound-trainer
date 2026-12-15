import type { CardScript } from "../schema";

/** "[Action]. Give a unit +5 :rb_might: this turn." */
export const PUNCH_FIRST: CardScript = {
  name: "Punch First",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: 5, duration: "thisTurn" },
    ],
  },
};
