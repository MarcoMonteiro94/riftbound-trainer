import type { CardScript } from "../schema";

/** "When I move to a battlefield, give another friendly unit +1 :rb_might: this turn." */
export const RIBBON_DANCER: CardScript = {
  name: "Ribbon Dancer",
  abilities: [
    {
      id: "onMoveGiveMight",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", self: false },
            count: { exact: 1 },
            bind: "other",
          },
          {
            kind: "giveMight",
            target: { bound: "other" },
            amount: 1,
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
