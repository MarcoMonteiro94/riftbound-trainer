import type { CardScript } from "../schema";

/** "When you draw your second card each turn, give a friendly unit +2 :rb_might: this turn." */
export const FRIGID_JEWEL: CardScript = {
  name: "Frigid Jewel",
  abilities: [
    {
      id: "secondDrawGiveMight",
      kind: "triggered",
      trigger: { event: "drew", player: "you", nth: 2 },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "giveMight", target: { bound: "unit" }, amount: 2, duration: "thisTurn" },
        ],
      },
    },
  ],
};
