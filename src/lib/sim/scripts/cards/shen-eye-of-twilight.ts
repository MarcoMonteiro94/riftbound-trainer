import type { CardScript } from "../schema";

/** "[Action][>] :rb_exhaust:: Give a friendly unit [Tank] this turn." */
export const SHEN_EYE_OF_TWILIGHT: CardScript = {
  name: "Shen - Eye of Twilight",
  abilities: [
    {
      id: "exhaustGiveTank",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { exhaustSelf: true },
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
            kind: "grantKeyword",
            target: { bound: "unit" },
            keyword: "tank",
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
