import type { CardScript } from "../schema";

/** "[Reaction]. Give two friendly units each +2 Might this turn." */
export const BACK_TO_BACK: CardScript = {
  name: "Back to Back",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 2 },
        bind: "units",
      },
      { kind: "giveMight", target: { bound: "units" }, amount: 2, duration: "thisTurn" },
    ],
  },
};
