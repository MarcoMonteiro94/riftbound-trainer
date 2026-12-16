import type { CardScript } from "../schema";

/**
 * "[Action]. Discard 1. Deal its Energy cost as damage to a unit at a
 * battlefield. (Ignore its Power cost.)"
 */
export const GET_EXCITED: CardScript = {
  name: "Get Excited!",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "discard", amount: 1, bind: "discarded" },
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      {
        kind: "deal",
        target: { bound: "target" },
        amount: { costOf: { bound: "discarded" } },
      },
    ],
  },
};
