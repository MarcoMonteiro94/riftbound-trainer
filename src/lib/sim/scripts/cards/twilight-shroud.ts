import type { CardScript } from "../schema";

/**
 * "Give a friendly unit +1 Might this turn. It can't be chosen by enemy
 * spells and abilities this turn. [Flow] [2]."
 */
export const TWILIGHT_SHROUD: CardScript = {
  name: "Twilight Shroud",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "giveMight", target: { bound: "unit" }, amount: 1, duration: "thisTurn" },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "shroudedFromEnemy",
            kind: "passive",
            effects: [
              {
                affects: { bound: "unit" },
                op: { kind: "untargetable", by: "enemy" },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
    ],
  },
  keywords: [{ id: "flow", value: { energy: 2 } }],
};
