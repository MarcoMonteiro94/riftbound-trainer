import type { CardScript } from "../schema";

/** "[Reaction]. Give a unit +2 :rb_might: this turn. Draw 1." */
export const DISCIPLINE: CardScript = {
  name: "Discipline",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: 2, duration: "thisTurn" },
      { kind: "draw", amount: 1 },
    ],
  },
};
