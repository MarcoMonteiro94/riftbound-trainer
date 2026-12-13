import type { CardScript } from "../schema";

/** "When you play me, ready another unit." Any other unit: the text does not say friendly. */
export const FIRST_MATE: CardScript = {
  name: "First Mate",
  abilities: [
    {
      id: "onPlayReady",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", self: false },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "ready", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
