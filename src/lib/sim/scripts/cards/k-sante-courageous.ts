import type { CardScript } from "../schema";

/**
 * "[Accelerate]. [Shield 2]. When I hold, channel 1 rune."
 */
export const K_SANTE_COURAGEOUS: CardScript = {
  name: "K'Sante - Courageous",
  abilities: [
    {
      id: "onHoldChannelRune",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "channel", amount: 1 },
    },
  ],
  keywords: [{ id: "accelerate" }, { id: "shield", value: 2 }],
};
