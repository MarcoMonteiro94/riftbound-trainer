import type { CardScript } from "../schema";

/** "[Action]. Give friendly units +5 Might this turn." */
export const GRAND_STRATEGEM: CardScript = {
  name: "Grand Strategem",
  abilities: [],
  effect: {
    kind: "giveMight",
    target: { type: "unit", controller: "friendly" },
    amount: 5,
    duration: "thisTurn",
  },
};
