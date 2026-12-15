import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play me to a battlefield, deal 2 to an enemy unit here."
 */
export const MISCHIEVOUS_MARAI: CardScript = {
  name: "Mischievous Marai",
  abilities: [
    {
      id: "onPlayToBattlefieldDeal",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true }, playedTo: "battlefield" },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "deal", target: { bound: "enemy" }, amount: 2 },
        ],
      },
    },
  ],
  keywords: [{ id: "hidden" }],
};
