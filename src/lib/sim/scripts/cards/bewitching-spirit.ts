import type { CardScript } from "../schema";

/** "When you play me, choose a player. They discard 1." */
export const BEWITCHING_SPIRIT: CardScript = {
  name: "Bewitching Spirit",
  abilities: [
    {
      id: "onPlayChosenDiscards",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "any", bind: "chosen" },
          {
            kind: "discard",
            who: { boundPlayer: { bound: "chosen" } },
            amount: 1,
          },
        ],
      },
    },
  ],
};
