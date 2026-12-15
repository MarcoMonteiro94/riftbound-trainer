import type { CardScript } from "../schema";

/** "[Accelerate]. [Assault 2]. When you play me, discard 2." */
export const JINX_DEMOLITIONIST: CardScript = {
  name: "Jinx - Demolitionist",
  abilities: [
    {
      id: "onPlayDiscardTwo",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "discard", amount: 2 },
    },
  ],
  keywords: [{ id: "accelerate" }, { id: "assault", value: 2 }],
};
