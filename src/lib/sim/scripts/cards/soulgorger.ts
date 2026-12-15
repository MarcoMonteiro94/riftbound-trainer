import type { CardScript } from "../schema";

/** "When you play me, you may play a unit from your trash, ignoring its Energy cost." */
export const SOULGORGER: CardScript = {
  name: "Soulgorger",
  abilities: [
    {
      id: "onPlayPlayUnit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: { type: "unit" },
        cost: { ignore: { energy: true } },
      },
    },
  ],
};
