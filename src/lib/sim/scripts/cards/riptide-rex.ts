import type { CardScript } from "../schema";

/** "When you play me, deal 6 to an enemy unit at a battlefield." */
export const RIPTIDE_REX: CardScript = {
  name: "Riptide Rex",
  abilities: [
    {
      id: "onPlayDealSix",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "battlefield" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "deal", target: { bound: "enemy" }, amount: 6 },
        ],
      },
    },
  ],
};
