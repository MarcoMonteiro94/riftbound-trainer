import type { CardScript } from "../schema";

/** "When I conquer, give a friendly unit +8 :rb_might: this turn." */
export const INVIOLUS_VOX: CardScript = {
  name: "Inviolus Vox",
  abilities: [
    {
      id: "onConquerGiveMight",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: 8,
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
