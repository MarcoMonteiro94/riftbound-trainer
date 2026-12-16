import type { CardScript } from "../schema";

/**
 * "When you play me, choose a friendly unit. Its base Might becomes 5 this
 * turn."
 */
export const HERALD_OF_THE_EMPEROR: CardScript = {
  name: "Herald of the Emperor",
  abilities: [
    {
      id: "onPlayBaseMightFive",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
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
            kind: "createDelayed",
            delayed: {
              window: { duration: "thisTurn" },
              ability: {
                id: "baseMightFive",
                kind: "passive",
                effects: [
                  {
                    affects: { bound: "unit" },
                    op: { kind: "setBaseMight", value: 5 },
                    duration: "thisTurn",
                  },
                ],
              },
            },
          },
        ],
      },
    },
  ],
};
