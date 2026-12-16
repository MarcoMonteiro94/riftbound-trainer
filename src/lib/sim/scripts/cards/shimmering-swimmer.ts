import type { CardScript } from "../schema";

/**
 * "You may kill a friendly unit or gear as an additional cost to play me.
 * When you play me, if you paid the additional cost, deal 2 to a unit."
 */
export const SHIMMERING_SWIMMER: CardScript = {
  name: "Shimmering Swimmer",
  abilities: [
    {
      id: "onPlayPaidDealTwo",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "kill" },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "deal", target: { bound: "unit" }, amount: 2 },
        ],
      },
    },
  ],
  additionalCosts: [
    {
      id: "kill",
      optional: true,
      cost: { kill: { filter: { type: ["unit", "gear"], controller: "friendly" } } },
    },
  ],
};
