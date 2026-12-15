import type { CardScript } from "../schema";

/** "When you play me, buff up to two other friendly units." */
export const KINKOU_MONK: CardScript = {
  name: "Kinkou Monk",
  abilities: [
    {
      id: "onPlayBuffUpToTwo",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", self: false },
            count: { upTo: 2 },
            bind: "units",
          },
          { kind: "buff", target: { bound: "units" } },
        ],
      },
    },
  ],
};
