import type { CardScript } from "../schema";

/** "When you discard me, you may pay [1] to give a friendly unit +2 Might this turn." */
export const MASK_MOTHER: CardScript = {
  name: "Mask Mother",
  abilities: [
    {
      id: "onDiscardPump",
      kind: "triggered",
      zone: "trash",
      trigger: { event: "discarded", filter: { self: true } },
      optional: true,
      cost: { energy: 1 },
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
            amount: 2,
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
