import type { CardScript } from "../schema";

/**
 * "You may pay [1][fury] as an additional cost to play me.
 * When you play me, if you paid the additional cost, deal 2 to a unit at a battlefield."
 */
export const BLAST_CORPS_CADET: CardScript = {
  name: "Blast Corps Cadet",
  abilities: [
    {
      id: "onPlayDealIfPaid",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "fury" },
      },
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
  additionalCosts: [{ id: "fury", optional: true, cost: { energy: 1, power: ["fury"] } }],
};
