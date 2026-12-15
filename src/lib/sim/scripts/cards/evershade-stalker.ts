import type { CardScript } from "../schema";

/** "When you play me, discard 1, then draw 1." */
export const EVERSHADE_STALKER: CardScript = {
  name: "Evershade Stalker",
  abilities: [
    {
      id: "onPlayDiscardDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1 },
          { kind: "draw", amount: 1 },
        ],
      },
    },
  ],
};
