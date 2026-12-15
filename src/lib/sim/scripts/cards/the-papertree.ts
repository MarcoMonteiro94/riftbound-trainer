import type { CardScript } from "../schema";

/** "When you hold here, each player channels 1 rune exhausted." */
export const THE_PAPERTREE: CardScript = {
  name: "The Papertree",
  abilities: [
    {
      id: "onHoldChannelBoth",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "channel", amount: 1, exhausted: true, player: "you" },
          { kind: "channel", amount: 1, exhausted: true, player: "opponent" },
        ],
      },
    },
  ],
};
