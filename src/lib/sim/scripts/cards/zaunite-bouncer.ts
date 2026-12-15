import type { CardScript } from "../schema";

/** "When you play me, return another unit at a battlefield to its owner's hand." */
export const ZAUNITE_BOUNCER: CardScript = {
  name: "Zaunite Bouncer",
  abilities: [
    {
      id: "onPlayBounce",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield", self: false },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "returnToHand", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
