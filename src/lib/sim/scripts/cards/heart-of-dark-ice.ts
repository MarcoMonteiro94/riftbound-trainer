import type { CardScript } from "../schema";

/** ":rb_exhaust:: Give a unit +3 :rb_might: this turn." */
export const HEART_OF_DARK_ICE: CardScript = {
  name: "Heart of Dark Ice",
  abilities: [
    {
      id: "exhaustGiveMight",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
          {
            kind: "giveMight",
            target: { bound: "target" },
            amount: 3,
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
