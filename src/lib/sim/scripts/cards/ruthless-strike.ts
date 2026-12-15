import type { CardScript } from "../schema";

/**
 * "[Action]. As an additional cost to play this, you may discard 1. Deal 3 to a unit at a
 * battlefield. If you paid the additional cost, deal 5 to it instead."
 */
export const RUTHLESS_STRIKE: CardScript = {
  name: "Ruthless Strike",
  abilities: [],
  additionalCosts: [{ id: "discard", optional: true, cost: { discard: { count: 1 } } }],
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
        kind: "ifYouDid",
        additional: "discard",
        then: { kind: "deal", target: { bound: "target" }, amount: 5 },
        else: { kind: "deal", target: { bound: "target" }, amount: 3 },
      },
    ],
  },
};
