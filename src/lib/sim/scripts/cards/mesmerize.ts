import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose one — Return a friendly unit to its owner's hand. /
 * Give an enemy unit -2 :rb_might: this turn."
 */
export const MESMERIZE: CardScript = {
  name: "Mesmerize",
  abilities: [],
  effect: {
    kind: "chooseMode",
    count: 1,
    modes: [
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "returnToHand", target: { bound: "unit" } },
        ],
      },
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: -2,
            duration: "thisTurn",
          },
        ],
      },
    ],
  },
};
