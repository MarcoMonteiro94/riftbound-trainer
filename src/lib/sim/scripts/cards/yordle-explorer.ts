import type { CardScript } from "../schema";

/** "When you play a card with Power cost [rainbow][rainbow] or more, draw 1." */
export const YORDLE_EXPLORER: CardScript = {
  name: "Yordle Explorer",
  abilities: [
    {
      id: "onPlayPowerCostTwoDraw",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { powerCost: { op: "gte", value: 2 } },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
