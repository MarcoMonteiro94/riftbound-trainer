import type { CardScript } from "../schema";

/**
 * "When I move, you may have another unit's base Might become 4 this turn."
 */
export const LULU_WHIMSICAL: CardScript = {
  name: "Lulu - Whimsical",
  abilities: [
    {
      id: "onMoveMayBaseMightFour",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", self: false },
              count: { exact: 1 },
              bind: "unit",
            },
            {
              kind: "createDelayed",
              delayed: {
                window: { duration: "thisTurn" },
                ability: {
                  id: "baseMightFour",
                  kind: "passive",
                  effects: [
                    {
                      affects: { bound: "unit" },
                      op: { kind: "setBaseMight", value: 4 },
                      duration: "thisTurn",
                    },
                  ],
                },
              },
            },
          ],
        },
      },
    },
  ],
};
