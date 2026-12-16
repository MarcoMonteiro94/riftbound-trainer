import type { CardScript } from "../schema";

/** "When you conquer here, you may discard 1 and channel 1 rune exhausted." */
export const RUINED_MONASTERY: CardScript = {
  name: "Ruined Monastery",
  abilities: [
    {
      id: "onConquerMayDiscardChannel",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            { kind: "discard", amount: 1 },
            { kind: "channel", amount: 1, exhausted: true },
          ],
        },
      },
    },
  ],
};
