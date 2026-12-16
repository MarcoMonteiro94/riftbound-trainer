import type { CardScript } from "../schema";

/**
 * "When you play me, deal 1 to each of up to 2 units."
 */
export const BILGEWATER_TRACKER: CardScript = {
  name: "Bilgewater Tracker",
  abilities: [
    {
      id: "onPlayDealToUpToTwo",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            filter: { type: "unit" },
            count: { upTo: 2 },
            bind: "units",
          },
          { kind: "deal", target: { bound: "units" }, amount: 1 },
        ],
      },
    },
  ],
};
