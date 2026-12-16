import type { CardScript } from "../schema";

/**
 * "[Action]. Deal 2 to a unit at a battlefield. This deals 1 Bonus Damage for
 * each card with this name in your trash."
 */
export const CONSUMING_CURSE: CardScript = {
  name: "Consuming Curse",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { zone: "trash", controller: "friendly", sameName: true },
          compare: { op: "gte", value: 1 },
        },
        then: {
          kind: "deal",
          target: { bound: "target" },
          amount: { countOf: { zone: "trash", controller: "friendly", sameName: true } },
          bonus: 2,
        },
        else: {
          kind: "deal",
          target: { bound: "target" },
          amount: 2,
        },
      },
    ],
  },
};
