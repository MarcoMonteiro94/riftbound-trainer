import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: [Buff] a friendly unit. If it's already buffed, give it
 * +2 :rb_might: this turn instead."
 */
export const IRIDESCENT_AVIAN: CardScript = {
  name: "Iridescent Avian",
  abilities: [
    {
      id: "exhaustBuffOrGiveMight",
      kind: "activated",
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
            kind: "if",
            condition: { kind: "boundBuffed", bound: "unit" },
            then: {
              kind: "giveMight",
              target: { bound: "unit" },
              amount: 2,
              duration: "thisTurn",
            },
            else: { kind: "buff", target: { bound: "unit" } },
          },
        ],
      },
    },
  ],
};
