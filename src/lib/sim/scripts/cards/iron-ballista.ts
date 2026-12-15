import type { CardScript } from "../schema";

/**
 * "This enters exhausted.": a mandatory replacement of its own entrance.
 * ":rb_exhaust:: Deal 2 to a unit at a battlefield.": an activated ability.
 */
export const IRON_BALLISTA: CardScript = {
  name: "Iron Ballista",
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
      id: "dealTwo",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield" },
            count: { exact: 1 },
            bind: "target",
          },
          { kind: "deal", target: { bound: "target" }, amount: 2 },
        ],
      },
    },
  ],
};
