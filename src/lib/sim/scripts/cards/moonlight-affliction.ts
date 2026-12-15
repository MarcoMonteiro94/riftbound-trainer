import type { CardScript } from "../schema";

/** "[Reaction]. Give a unit -10 :rb_might: this turn." */
export const MOONLIGHT_AFFLICTION: CardScript = {
  name: "Moonlight Affliction",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "giveMight", target: { bound: "target" }, amount: -10, duration: "thisTurn" },
    ],
  },
};
