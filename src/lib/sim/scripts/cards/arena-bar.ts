import type { CardScript } from "../schema";

/** ":rb_exhaust:: Buff an exhausted friendly unit." */
export const ARENA_BAR: CardScript = {
  name: "Arena Bar",
  abilities: [
    {
      id: "buffExhausted",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", exhausted: true },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
