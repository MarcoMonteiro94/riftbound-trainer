import type { CardScript } from "../schema";

/**
 * "This enters exhausted.
 * [Exhaust]: Empower another gear. (It becomes Empowered if it's not already.)"
 */
export const HEXTECH_FORMULA: CardScript = {
  name: "Hextech Formula",
  abilities: [
    {
      id: "enterExhausted",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: true }],
    },
    {
      id: "empowerAnotherGear",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "gear", self: false },
            count: { exact: 1 },
            bind: "gear",
          },
          { kind: "empower", target: { bound: "gear" } },
        ],
      },
    },
  ],
};
