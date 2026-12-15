import type { CardScript } from "../schema";

/** "[Reaction]. Give a unit -1 Might this turn, to a minimum of 1 Might. Draw 1." */
export const STUPEFY: CardScript = {
  name: "Stupefy",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: -1, duration: "thisTurn", min: 1 },
      { kind: "draw", amount: 1 },
    ],
  },
};
