import type { CardScript } from "../schema";

/** "[Reaction]. Give a unit -4 Might this turn, to a minimum of 1 Might." */
export const SMOKE_SCREEN: CardScript = {
  name: "Smoke Screen",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: -4, duration: "thisTurn", min: 1 },
    ],
  },
};
