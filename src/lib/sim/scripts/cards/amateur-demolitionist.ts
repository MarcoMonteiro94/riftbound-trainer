import type { CardScript } from "../schema";

/**
 * "When you play me, play a Bomb gear token to a battlefield."
 */
export const AMATEUR_DEMOLITIONIST: CardScript = {
  name: "Amateur Demolitionist",
  abilities: [
    {
      id: "onPlayBomb",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Bomb", count: 1, location: "chosenBattlefield" },
    },
  ],
};
