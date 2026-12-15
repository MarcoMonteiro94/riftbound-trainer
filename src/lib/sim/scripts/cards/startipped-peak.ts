import type { CardScript } from "../schema";

/** "When you hold here, you may channel 1 rune exhausted." */
export const STARTIPPED_PEAK: CardScript = {
  name: "Startipped Peak",
  abilities: [
    {
      id: "onHoldMayChannel",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: { kind: "may", step: { kind: "channel", amount: 1, exhausted: true } },
    },
  ],
};
